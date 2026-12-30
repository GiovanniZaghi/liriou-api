import type { IntegrationEvents, IntegrationEventType } from '../../../shared/application/integration-events'
import type { TransactionRunner } from '../../../shared/application/transaction'
import { OrderLifecycle } from '../../orders/application/order-lifecycle'
import { CancelSource, Order, OrderStatus, type OrderProps } from '../../orders/domain/order'
import type { OrderRepository } from '../../orders/domain/order.repository'
import { OrderStock, type ReservationLine } from '../../products/domain/order-stock'
import { Product, type ProductProps } from '../../products/domain/product'
import { ProductCategory } from '../../products/domain/product-category'
import type { StockLedger } from '../../products/domain/stock-ledger'
import { expiryDecision } from '../domain/order-expiry'
import { EMPTY_INSTRUCTIONS, Payment, PaymentMethod, PaymentStatus, type GatewaySnapshot } from '../domain/payment'
import type { PaymentGateway } from '../domain/payment-gateway'
import type { PaymentRepository } from '../domain/payment.repository'
import { ExpireUnpaidOrdersUseCase } from './expire-orders.use-case'
import { SyncPaymentUseCase } from './payments.use-cases'

const product = (id: string, stock: number) =>
  Product.restore({
    id, slug: id, sku: id.toUpperCase(), name: id, description: '', category: ProductCategory.ACESSORIO,
    priceCents: 2990, compareAtPriceCents: null, colorName: null, colorHex: null, badge: null, imageUrl: '/x.jpg',
    hoverImageUrl: null, gallery: [], kit: null, stock, reserved: 0, minStock: 0, isActive: true, sortOrder: 0,
    weightGrams: 100, lengthCm: 16, widthCm: 11, heightCm: 4, createdAt: new Date(), updatedAt: new Date(),
  } as ProductProps)

const newOrder = () =>
  Order.place({
    number: 1024,
    customer: { name: 'Ana Souza', email: 'ana@x.com', cpf: '12345678909', phone: '11999999999' },
    shippingAddress: { cep: '01001000', street: 'Rua A', number: '1', complement: '', district: 'Centro', city: 'São Paulo', state: 'SP' },
    shippingOption: { id: '04510', label: 'PAC', carrier: 'Correios', carrierCode: null, service: 'PAC', deliveryDays: 5, quotedPriceCents: 1850 },
    couponCode: null,
    giftWrap: false,
    items: [
      { lineKey: 'rosa', kitContents: null, productId: 'rosa', productName: 'Rosa', sku: 'ROSA', imageUrl: '/x.jpg', unitPriceCents: 2990, quantity: 2 },
      {
        lineKey: 'kit', productId: 'kit', productName: 'Kit', sku: 'KIT', imageUrl: '/x.jpg', unitPriceCents: 5990, quantity: 1,
        kitContents: [{ productId: 'touca', name: 'Touca', colorName: null, colorHex: null, quantity: 1, chosen: false }],
      },
    ],
    totals: { subtotalCents: 11970, discountCents: 0, shippingCents: 1850, totalCents: 13820 },
  } as unknown as Parameters<typeof Order.place>[0])

/** Loja em memória com as mesmas regras do banco (OrderStock) */
function store(stock: Record<string, number>) {
  const products = new Map(Object.entries(stock).map(([id, qty]) => [id, product(id, qty)]))
  const lines = new Map<string, Map<string, ReservationLine>>()
  const orders = new Map<string, Order>()
  const events: { type: IntegrationEventType; id: string }[] = []

  const clone = (o: Order) => Order.restore(structuredClone((o as unknown as { props: OrderProps }).props))
  const orderRepo = {
    nextNumber: async () => 1024,
    save: async (o: Order) => void orders.set(o.id, clone(o)),
    findById: async (id: string) => (orders.has(id) ? clone(orders.get(id)!) : null),
    lockById: async (id: string) => (orders.has(id) ? clone(orders.get(id)!) : null),
    updateStatus: async (o: Order) => void orders.set(o.id, clone(o)),
    updateVisibility: async () => {},
    touch: async () => {},
    findAwaitingPaymentBefore: async () => [...orders.values()].filter((o) => o.isAwaitingPayment).map((o) => o.id),
  } satisfies OrderRepository
  const ledger: StockLedger = {
    apply: async (ref, _ids, change) => {
      const own = lines.get(ref.orderId) ?? new Map()
      lines.set(ref.orderId, own)
      const s = new OrderStock(ref, products, own)
      change(s)
      return s.dirtyProducts
    },
  }
  const tx: TransactionRunner = { run: (work) => work() }
  const bus: IntegrationEvents = { publish: async (type, id) => void events.push({ type, id }) }
  const lifecycle = new OrderLifecycle(tx, orderRepo, ledger, bus)
  return { products, orders, orderRepo, lifecycle, events }
}

function payments(payment: Payment) {
  const repo = {
    save: async () => {},
    findLatestByOrder: async () => payment,
    findByGatewayOrderId: async () => payment,
  } satisfies PaymentRepository
  const snapshot: GatewaySnapshot = { gatewayOrderId: 'MP1', status: PaymentStatus.APPROVED, statusDetail: 'accredited', instructions: EMPTY_INSTRUCTIONS }
  const gateway = { charge: jest.fn(), fetch: jest.fn(async () => snapshot) } as unknown as PaymentGateway & { fetch: jest.Mock }
  return { repo, gateway, snapshot }
}

describe('Venda baixa o estoque', () => {
  it('criar o pedido reserva as peças (kit tira das peças, não dele mesmo)', async () => {
    const s = store({ rosa: 5, touca: 1 })
    await s.lifecycle.place(newOrder())
    expect(s.products.get('rosa')!.available).toBe(3)
    expect(s.products.get('touca')!.available).toBe(0)
    expect(s.events.map((e) => e.type)).toEqual(['order.created', 'stock.changed', 'stock.changed'])
  })

  it('webhook do Mercado Pago chegando duas vezes baixa uma vez só', async () => {
    const s = store({ rosa: 5, touca: 1 })
    const order = newOrder()
    await s.lifecycle.place(order)
    const payment = Payment.start({ orderId: order.id, method: PaymentMethod.PIX, amountCents: 13820, installments: 1 })
    const p = payments(payment)
    const sync = new SyncPaymentUseCase(s.orderRepo, p.repo, p.gateway, s.lifecycle)

    await sync.execute('MP1')
    await sync.execute('MP1')
    // Mesmo se o status mudar de novo no gateway (ex.: detalhe diferente), o pedido já pago não baixa outra vez
    p.snapshot.statusDetail = 'accredited_again'
    await sync.execute('MP1')

    expect(s.orders.get(order.id)!.status).toBe(OrderStatus.PAGO)
    expect(s.products.get('rosa')!.stock).toBe(3)
    expect(s.products.get('rosa')!.reserved).toBe(0)
    expect(s.products.get('touca')!.stock).toBe(0)
    expect(s.events.filter((e) => e.type === 'order.paid')).toHaveLength(1)
  })

  it('estorno de pedido pago devolve as peças', async () => {
    const s = store({ rosa: 5, touca: 1 })
    const order = newOrder()
    await s.lifecycle.place(order)
    await s.lifecycle.markPaid(order.id)
    await s.lifecycle.cancel(order.id, CancelSource.PAGAMENTO, 'Pagamento estornado')
    expect(s.products.get('rosa')!.stock).toBe(5)
    expect(s.products.get('touca')!.stock).toBe(1)
    expect(s.orders.get(order.id)!.cancelSource).toBe(CancelSource.PAGAMENTO)
  })

  it('cancelar no painel com motivo libera a reserva; cancelar de novo não muda nada', async () => {
    const s = store({ rosa: 5, touca: 1 })
    const order = newOrder()
    await s.lifecycle.place(order)
    expect(await s.lifecycle.cancel(order.id, CancelSource.PAINEL, 'Cliente desistiu')).toBe(true)
    expect(await s.lifecycle.cancel(order.id, CancelSource.PAINEL)).toBe(false)
    expect(s.products.get('rosa')!.available).toBe(5)
    expect(s.orders.get(order.id)!.cancelReason).toBe('Cliente desistiu')
  })
})

describe('Vencimento de pedidos', () => {
  const hours = (h: number) => new Date(Date.now() - h * 3_600_000)
  const pending = (method: PaymentMethod, expiresAt: Date | null, createdAt = hours(2)) =>
    Payment.restore({
      id: 'p', orderId: 'o', method, status: PaymentStatus.PENDING, statusDetail: 'waiting', amountCents: 100, installments: 1,
      gatewayOrderId: 'MP1', instructions: { ...EMPTY_INSTRUCTIONS, expiresAt }, createdAt, updatedAt: createdAt,
    })

  it('sem nenhuma tentativa de pagamento, vence depois de 1 hora', () => {
    expect(expiryDecision({ createdAt: hours(0.5) }, null)).toBe('keep')
    expect(expiryDecision({ createdAt: hours(2) }, null)).toBe('cancel')
  })

  it('Pix vencido confere no gateway antes de cancelar; boleto tem folga de 4 dias para compensar', () => {
    expect(expiryDecision({ createdAt: hours(30) }, pending(PaymentMethod.PIX, hours(1)))).toBe('recheck')
    expect(expiryDecision({ createdAt: hours(30) }, pending(PaymentMethod.PIX, hours(-1)))).toBe('keep')
    expect(expiryDecision({ createdAt: hours(80) }, pending(PaymentMethod.BOLETO, hours(48)))).toBe('keep')
    expect(expiryDecision({ createdAt: hours(200) }, pending(PaymentMethod.BOLETO, hours(100)))).toBe('recheck')
  })

  it('cartão recusado segura a reserva por 1 hora (a cliente pode tentar de novo)', () => {
    const r = (h: number) =>
      Payment.restore({
        id: 'p', orderId: 'o', method: PaymentMethod.CREDIT_CARD, status: PaymentStatus.REJECTED, statusDetail: 'cc_rejected',
        amountCents: 100, installments: 1, gatewayOrderId: 'MP1', instructions: EMPTY_INSTRUCTIONS, createdAt: hours(h), updatedAt: hours(h),
      })
    expect(expiryDecision({ createdAt: hours(3) }, r(0.5))).toBe('keep')
    expect(expiryDecision({ createdAt: hours(3) }, r(2))).toBe('cancel')
  })

  it('job: Pix vencido mas aprovado no gateway vira pago; o resto é cancelado e libera as peças', async () => {
    const s = store({ rosa: 10, touca: 5 })
    const paidLate = newOrder()
    const abandoned = newOrder()
    await s.lifecycle.place(paidLate)
    await s.lifecycle.place(abandoned)

    const pix = pending(PaymentMethod.PIX, hours(1))
    const payRepo = {
      save: async () => {},
      findLatestByOrder: async (id: string) => (id === paidLate.id ? pix : null),
      findByGatewayOrderId: async () => pix,
    } satisfies PaymentRepository
    const gateway = {
      charge: jest.fn(),
      fetch: jest.fn(async () => ({ gatewayOrderId: 'MP1', status: PaymentStatus.APPROVED, statusDetail: 'accredited', instructions: EMPTY_INSTRUCTIONS })),
    } as unknown as PaymentGateway
    const job = new ExpireUnpaidOrdersUseCase(s.orderRepo, payRepo, gateway, s.lifecycle)

    const result = await job.execute(new Date(Date.now() + 3 * 3_600_000))
    expect(result).toEqual({ cancelled: 1, paid: 1 })
    expect(s.orders.get(paidLate.id)!.status).toBe(OrderStatus.PAGO)
    expect(s.orders.get(abandoned.id)!.cancelSource).toBe(CancelSource.VENCIMENTO)
    // 10 − 2 vendidas; as 2 do pedido abandonado voltaram ao disponível
    expect(s.products.get('rosa')!.stock).toBe(8)
    expect(s.products.get('rosa')!.available).toBe(8)
  })

  it('boleto aprovado depois de o pedido vencer reabre o pedido como pago e baixa as peças', async () => {
    const s = store({ rosa: 5, touca: 1 })
    const order = newOrder()
    await s.lifecycle.place(order)
    await s.lifecycle.cancel(order.id, CancelSource.VENCIMENTO, 'Pagamento não realizado no prazo')
    expect(s.products.get('rosa')!.available).toBe(5)

    expect(await s.lifecycle.markPaid(order.id)).toBe(true)
    expect(s.orders.get(order.id)!.status).toBe(OrderStatus.PAGO)
    expect(s.products.get('rosa')!.stock).toBe(3)
  })
})
