import type { Paginated, PageRequest } from '../../../shared/application/pagination'
import type { Cents } from '../../../shared/domain/money'
import type { ShippingAddress } from '../../cart/domain/checkout-data'
import type { ErpFulfillment, FulfillmentStage } from '../domain/fulfillment'
import type { OrderKitContent, OrderStatus } from '../domain/order'

/**
 * Lado de leitura (CQRS) dos pedidos no dashboard.
 * Junta pedido, último pagamento e envio num modelo pensado para a tela, sem regras de escrita.
 */

export interface AdminOrderFilters {
  /** Número do pedido, nome, e-mail, telefone ou CPF */
  q?: string
  status?: OrderStatus
  /** Só pedidos pagos que ainda não têm etiqueta de envio */
  toShip?: boolean
  /** Todos os pedidos de uma cliente (tela de clientes) */
  email?: string
  /** true = aba Ocultos (entregues + ocultados à mão). Sem isso, a fila esconde os dois (os entregues voltam numa busca). */
  hidden?: boolean
}

export interface AdminOrderPaymentRef {
  method: string
  status: string
  installments: number
}

export interface AdminOrderShipmentRef {
  status: string
  trackingNumber: string | null
}

export interface AdminOrderRow {
  id: string
  number: number
  status: OrderStatus
  customer: { name: string; email: string; phone: string }
  city: string
  state: string
  itemCount: number
  totalCents: Cents
  /** Embalagem de Natal */
  giftWrap: boolean
  /** Tentativa de pagamento mais recente */
  payment: AdminOrderPaymentRef | null
  shipment: AdminOrderShipmentRef | null
  /** Etapa que a cliente vê (Recebido → Pago → Separando → Enviado → Entregue) */
  stage: FulfillmentStage
  /** Entregue / recebido pela cliente: sai da fila */
  deliveredAt: Date | null
  /** Ocultado à mão (ex.: teste): sai da fila e dos indicadores */
  hiddenAt: Date | null
  /** Nota fiscal e envio informados pelo ERP (Synk) */
  erp: ErpFulfillment | null
  paidAt: Date | null
  /** Quando, quem (pagamento, vencimento, painel) e por quê */
  cancellation: { at: Date; source: string; reason: string | null } | null
  createdAt: Date
}

export interface AdminOrderPayment {
  id: string
  method: string
  status: string
  statusDetail: string
  amountCents: Cents
  installments: number
  createdAt: Date
}

export interface AdminOrderDetail extends AdminOrderRow {
  customer: AdminOrderRow['customer'] & { cpf: string; birthDate: string | null }
  shippingAddress: ShippingAddress
  shippingLabel: string
  couponCode: string | null
  items: {
    lineKey: string
    /** Conteúdo de 1 kit como foi comprado (null = item comum) */
    kitContents: OrderKitContent[] | null
    productId: string
    name: string
    sku: string
    image: string
    unitPriceCents: Cents
    quantity: number
    /** Cor atual do produto no estoque (o nome do produto nem sempre traz a cor) */
    colorName: string | null
    colorHex: string | null
  }[]
  totals: { subtotalCents: Cents; discountCents: Cents; shippingCents: Cents; totalCents: Cents }
  payments: AdminOrderPayment[]
  /** Última troca de itens feita no dashboard */
  itemsEditedAt: Date | null
  updatedAt: Date
}

export interface AdminOrdersSummary {
  total: number
  awaitingPayment: number
  paid: number
  cancelled: number
  /** Pagos sem etiqueta: o que precisa ser despachado */
  toShip: number
  paidValueCents: Cents
  awaitingValueCents: Cents
  today: number
  /** Na aba Ocultos (entregues + ocultados à mão) */
  hidden: number
}

export abstract class AdminOrdersQuery {
  abstract summary(): Promise<AdminOrdersSummary>
  abstract list(filters: AdminOrderFilters, page: PageRequest): Promise<Paginated<AdminOrderRow>>
  abstract detail(id: string): Promise<AdminOrderDetail | null>
}
