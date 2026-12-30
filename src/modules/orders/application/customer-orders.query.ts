import type { Cents } from '../../../shared/domain/money'
import type { ShippingAddress } from '../../cart/domain/checkout-data'
import type { TrackingEvent } from '../../shipping/domain/shipping-gateway'
import type { FulfillmentStage } from '../domain/fulfillment'
import type { OrderStatus } from '../domain/order'

/** Avaliação que a cliente deixou no pedido (com o status da moderação). */
export interface CustomerOrderReview {
  rating: number
  comment: string | null
  status: 'pendente' | 'aprovada' | 'recusada'
  createdAt: Date
}

/**
 * Lado de leitura (CQRS) da área da cliente: "meus pedidos".
 * Só é chamado com sessão (CPF + e-mail da compra conferidos), então traz o endereço completo.
 */
export interface CustomerOrderView {
  /** Interno (não sai na resposta HTTP): usado para vincular a avaliação */
  id: string
  number: number
  status: OrderStatus
  stage: FulfillmentStage
  totalCents: Cents
  items: {
    name: string
    quantity: number
    image: string
    colorName: string | null
    colorHex: string | null
    /** O que veio no kit (null = item comum) */
    kitContents: { name: string; colorName: string | null; colorHex: string | null; quantity: number; chosen: boolean }[] | null
  }[]
  shipping: { label: string; pickup: boolean; deliveryDays: number | null }
  tracking: { number: string | null; url: string | null; lastEvent: TrackingEvent | null; carrier?: string | null } | null
  /** Nota fiscal informada pelo ERP */
  invoice: { number: string | null; series: string | null; key: string; pdfUrl: string | null } | null
  giftWrap: boolean
  address: ShippingAddress
  review: CustomerOrderReview | null
  deliveredAt: Date | null
  createdAt: Date
}

export interface CustomerOrdersResult {
  /** Primeiro nome da compra mais recente (para a saudação) */
  firstName: string | null
  orders: CustomerOrderView[]
}

export abstract class CustomerOrdersQuery {
  /**
   * Confere o "login": existe pedido com este CPF e este e-mail?
   * Devolve o primeiro nome (para a saudação) ou null.
   */
  abstract matchCredentials(cpf: string, email: string): Promise<{ firstName: string } | null>
  /** Pedidos do CPF (11 dígitos), mais recentes primeiro */
  abstract byCpf(cpf: string): Promise<CustomerOrdersResult>
  /** Um pedido da cliente pelo número (null se não for dela) */
  abstract findOne(cpf: string, number: number): Promise<CustomerOrderView | null>
}
