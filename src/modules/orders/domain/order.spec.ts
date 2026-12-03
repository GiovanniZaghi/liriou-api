import { Order, OrderStatus, type OrderItem, type OrderProps } from './order'
import { InvalidOrderItemsError, OrderCancelledError, OrderNotPaidError } from './order.errors'

const item = (productId: string, unitPriceCents: number, quantity = 1): OrderItem => ({
  lineKey: productId,
  kitContents: null,
  productId,
  productName: `Produto ${productId}`,
  sku: productId.toUpperCase(),
  imageUrl: '/x.jpg',
  unitPriceCents,
  quantity,
})

const order = (status: OrderStatus, deliveredAt: Date | null = null) =>
  Order.restore({
    id: 'o1',
    number: 1001,
    status,
    deliveredAt,
    hiddenAt: null,
    itemsEditedAt: null,
    items: [item('rosa', 5990)],
    totals: { subtotalCents: 5990, discountCents: 599, shippingCents: 1500, totalCents: 6891 },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as OrderProps)

describe('Order · entregue', () => {
  it('pedido pago pode ser marcado como entregue (uma vez) e desocultado', () => {
    const o = order(OrderStatus.PAGO)
    expect(o.markDelivered()).toBe(true)
    expect(o.deliveredAt).toBeInstanceOf(Date)
    expect(o.markDelivered()).toBe(false)
    expect(o.unhide()).toBe(true)
    expect(o.deliveredAt).toBeNull()
    expect(o.unhide()).toBe(false)
  })

  it('só pedido pago pode ser marcado como entregue', () => {
    expect(() => order(OrderStatus.AGUARDANDO_PAGAMENTO).markDelivered()).toThrow(OrderNotPaidError)
    expect(() => order(OrderStatus.CANCELADO).markDelivered()).toThrow(OrderNotPaidError)
  })
})

describe('Order · ocultar', () => {
  it('qualquer pedido pode ser ocultado (ex.: teste) e desocultado', () => {
    const o = order(OrderStatus.AGUARDANDO_PAGAMENTO)
    expect(o.hide()).toBe(true)
    expect(o.hiddenAt).toBeInstanceOf(Date)
    expect(o.hide()).toBe(false)
    expect(o.unhide()).toBe(true)
    expect(o.hiddenAt).toBeNull()
  })

  it('desocultar um pedido entregue e oculto devolve à fila ativa', () => {
    const o = order(OrderStatus.PAGO, new Date())
    o.hide()
    o.unhide()
    expect(o.hiddenAt).toBeNull()
    expect(o.deliveredAt).toBeNull()
  })
})

describe('Order · trocar itens', () => {
  it('recalcula subtotal, desconto e total; frete fica igual', () => {
    const o = order(OrderStatus.PAGO)
    o.replaceItems([item('azul', 6990), item('laco', 2000, 2)], (sub) => Math.round(sub * 0.1))
    expect(o.items.map((i) => i.productId)).toEqual(['azul', 'laco'])
    expect(o.totals).toEqual({ subtotalCents: 10990, discountCents: 1099, shippingCents: 1500, totalCents: 11391 })
    expect(o.itemsEditedAt).toBeInstanceOf(Date)
  })

  it('desconto nunca passa do subtotal', () => {
    const o = order(OrderStatus.AGUARDANDO_PAGAMENTO)
    o.replaceItems([item('mini', 1000)], () => 5000)
    expect(o.totals).toMatchObject({ subtotalCents: 1000, discountCents: 1000, totalCents: 1500 })
  })

  it('recusa lista vazia, produto repetido e quantidade inválida', () => {
    const o = order(OrderStatus.PAGO)
    expect(() => o.replaceItems([], () => 0)).toThrow(InvalidOrderItemsError)
    expect(() => o.replaceItems([item('a', 100), item('a', 100)], () => 0)).toThrow(InvalidOrderItemsError)
    expect(() => o.replaceItems([item('a', 100, 0)], () => 0)).toThrow(InvalidOrderItemsError)
    expect(() => o.replaceItems([item('a', 100, 1.5)], () => 0)).toThrow(InvalidOrderItemsError)
    expect(o.totals.totalCents).toBe(6891)
  })

  it('pedido cancelado não pode ser alterado', () => {
    expect(() => order(OrderStatus.CANCELADO).replaceItems([item('a', 100)], () => 0)).toThrow(OrderCancelledError)
  })
})
