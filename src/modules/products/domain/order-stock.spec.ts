import { stockNeedsOf } from '../../orders/domain/order-stock-needs'
import type { OrderItem } from '../../orders/domain/order'
import { OrderStock, ReservationStatus, StockUnavailableError, type ReservationLine } from './order-stock'
import { Product, type ProductProps } from './product'
import { ProductCategory } from './product-category'
import { StockMovementType } from './stock-movement'

const product = (id: string, stock: number, reserved = 0) =>
  Product.restore({
    id,
    slug: id,
    sku: id.toUpperCase(),
    name: `Produto ${id}`,
    description: '',
    category: ProductCategory.ACESSORIO,
    priceCents: 2990,
    compareAtPriceCents: null,
    colorName: null,
    colorHex: null,
    badge: null,
    imageUrl: '/x.jpg',
    hoverImageUrl: null,
    gallery: [],
    kit: null,
    stock,
    reserved,
    minStock: 0,
    isActive: true,
    sortOrder: 0,
    weightGrams: 100,
    lengthCm: 16,
    widthCm: 11,
    heightCm: 4,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as ProductProps)

const ref = { orderId: 'o1', orderNumber: 1024 }

function ledger(products: Product[], lines: ReservationLine[] = []) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const map = new Map(lines.map((l) => [l.productId, { ...l }]))
  return { stock: new OrderStock(ref, byId, map), byId, lines: map }
}

const needs = (entries: Record<string, number>) => new Map(Object.entries(entries))

describe('OrderStock · reserva', () => {
  it('separa as peças sem mexer no saldo físico e registra o movimento com o nº do pedido', () => {
    const { stock, byId, lines } = ledger([product('rosa', 5)])
    stock.reserve(needs({ rosa: 2 }))

    const rosa = byId.get('rosa')!
    expect(rosa.stock).toBe(5)
    expect(rosa.reserved).toBe(2)
    expect(rosa.available).toBe(3)
    expect(lines.get('rosa')).toEqual({ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA })
    expect(stock.movements).toHaveLength(1)
    expect(stock.movements[0]).toMatchObject({ type: StockMovementType.RESERVA, quantity: 2, orderId: 'o1', reason: 'Pedido nº 1024' })
  })

  it('sem disponível para um item, não reserva nada e aponta o que faltou', () => {
    const { stock, byId } = ledger([product('rosa', 5), product('azul', 3, 2)])
    expect(() => stock.reserve(needs({ rosa: 1, azul: 2 }))).toThrow(StockUnavailableError)
    try {
      stock.reserve(needs({ rosa: 1, azul: 2 }))
    } catch (err) {
      expect((err as StockUnavailableError).productIds).toEqual(['azul'])
    }
    expect(byId.get('rosa')!.reserved).toBe(0)
    expect(stock.movements).toHaveLength(0)
  })

  it('reserva já feita não é refeita (idempotente)', () => {
    const { stock, byId } = ledger([product('rosa', 5, 2)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }])
    stock.reserve(needs({ rosa: 2 }))
    expect(byId.get('rosa')!.reserved).toBe(2)
    expect(stock.movements).toHaveLength(0)
  })
})

describe('OrderStock · baixa e devolução', () => {
  it('pagamento confirmado converte a reserva em saída; repetir não baixa de novo', () => {
    const { stock, byId, lines } = ledger([product('rosa', 5, 2)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }])
    stock.commit()
    stock.commit()

    expect(byId.get('rosa')!.stock).toBe(3)
    expect(byId.get('rosa')!.reserved).toBe(0)
    expect(lines.get('rosa')!.status).toBe(ReservationStatus.BAIXADA)
    expect(stock.movements.map((m) => m.type)).toEqual([StockMovementType.VENDA])
  })

  it('cancelar antes do pagamento libera a reserva', () => {
    const { stock, byId, lines } = ledger([product('rosa', 5, 2)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }])
    stock.release()
    expect(byId.get('rosa')!.stock).toBe(5)
    expect(byId.get('rosa')!.available).toBe(5)
    expect(lines.get('rosa')!.status).toBe(ReservationStatus.LIBERADA)
    expect(stock.movements[0].type).toBe(StockMovementType.LIBERACAO)
  })

  it('cancelar pedido pago devolve as peças; repetir não devolve de novo', () => {
    const { stock, byId, lines } = ledger([product('rosa', 3)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.BAIXADA }])
    stock.release()
    stock.release()
    expect(byId.get('rosa')!.stock).toBe(5)
    expect(lines.get('rosa')!.status).toBe(ReservationStatus.DEVOLVIDA)
    expect(stock.movements.map((m) => m.type)).toEqual([StockMovementType.DEVOLUCAO])
  })

  it('baixa não bloqueia venda paga mesmo se o saldo físico foi reduzido por fora', () => {
    const { stock, byId } = ledger([product('rosa', 1, 2)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }])
    stock.commit()
    expect(byId.get('rosa')!.stock).toBe(0)
    expect(byId.get('rosa')!.reserved).toBe(0)
  })

  it('pagamento depois do vencimento baixa o que tinha sido liberado (uma vez)', () => {
    const { stock, byId, lines } = ledger([product('rosa', 5)], [{ productId: 'rosa', quantity: 2, status: ReservationStatus.LIBERADA }])
    stock.commitAfterExpiry()
    stock.commitAfterExpiry()
    expect(byId.get('rosa')!.stock).toBe(3)
    expect(lines.get('rosa')!.status).toBe(ReservationStatus.BAIXADA)
  })

  it('pedido anterior ao controle (sem linhas) não mexe no estoque', () => {
    const { stock, byId } = ledger([product('rosa', 5)])
    stock.commit()
    stock.release()
    stock.adjust(needs({ rosa: 3 }), 'committed')
    expect(byId.get('rosa')!.stock).toBe(5)
    expect(stock.movements).toHaveLength(0)
  })
})

describe('OrderStock · troca de itens', () => {
  it('pedido aguardando pagamento: reserva o que entrou e libera o que saiu', () => {
    const { stock, byId, lines } = ledger(
      [product('rosa', 5, 2), product('azul', 4)],
      [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }],
    )
    stock.adjust(needs({ rosa: 1, azul: 3 }), 'reserved')
    expect(byId.get('rosa')!.reserved).toBe(1)
    expect(byId.get('azul')!.reserved).toBe(3)
    expect(lines.get('azul')).toEqual({ productId: 'azul', quantity: 3, status: ReservationStatus.ATIVA })
  })

  it('pedido pago: baixa o que entrou e devolve o que saiu', () => {
    const { stock, byId } = ledger(
      [product('rosa', 3), product('azul', 4)],
      [{ productId: 'rosa', quantity: 2, status: ReservationStatus.BAIXADA }],
    )
    stock.adjust(needs({ azul: 1 }), 'committed')
    expect(byId.get('rosa')!.stock).toBe(5)
    expect(byId.get('azul')!.stock).toBe(3)
  })

  it('sem saldo para o que entrou, recusa sem mexer em nada', () => {
    const { stock, byId } = ledger(
      [product('rosa', 5, 2), product('azul', 1)],
      [{ productId: 'rosa', quantity: 2, status: ReservationStatus.ATIVA }],
    )
    expect(() => stock.adjust(needs({ azul: 2 }), 'reserved')).toThrow(StockUnavailableError)
    expect(byId.get('rosa')!.reserved).toBe(2)
    expect(byId.get('azul')!.reserved).toBe(0)
  })
})

describe('stockNeedsOf · kits', () => {
  const line = (over: Partial<OrderItem>): OrderItem => ({
    lineKey: 'x',
    kitContents: null,
    productId: 'x',
    productName: 'X',
    sku: 'X',
    imageUrl: '/x.jpg',
    unitPriceCents: 1000,
    quantity: 1,
    ...over,
  })

  it('kit montado consome as peças (quantidade da composição × kits); o kit em si não', () => {
    const items = [
      line({
        lineKey: 'kit',
        productId: 'kit',
        quantity: 2,
        kitContents: [
          { productId: 'touca', name: 'Touca', colorName: null, colorHex: null, quantity: 1, chosen: false },
          { productId: 'rosa', name: 'Rosa', colorName: null, colorHex: null, quantity: 3, chosen: true },
        ],
      }),
      line({ lineKey: 'rosa', productId: 'rosa', quantity: 1 }),
    ]
    expect(stockNeedsOf(items)).toEqual(new Map([['touca', 2], ['rosa', 7]]))
  })

  it('o mesmo estoque serve ao kit e à venda avulsa: reservar o kit tira das peças', () => {
    const items = [
      line({
        lineKey: 'kit',
        productId: 'kit',
        kitContents: [{ productId: 'touca', name: 'Touca', colorName: null, colorHex: null, quantity: 1, chosen: false }],
      }),
    ]
    const { stock, byId } = ledger([product('touca', 1)])
    stock.reserve(stockNeedsOf(items))
    expect(byId.get('touca')!.available).toBe(0)
    expect(byId.has('kit')).toBe(false)
  })
})
