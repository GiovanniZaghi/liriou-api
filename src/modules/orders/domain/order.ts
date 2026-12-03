import { randomUUID } from 'node:crypto'
import type { Cents } from '../../../shared/domain/money'
import type { Customer, ShippingAddress } from '../../cart/domain/checkout-data'
import { InvalidOrderItemsError, OrderCancelledError, OrderNotPaidError } from './order.errors'

export enum OrderStatus {
  AGUARDANDO_PAGAMENTO = 'aguardando_pagamento',
  PAGO = 'pago',
  CANCELADO = 'cancelado',
}

/** Uma peça de dentro do kit, congelada na compra (nome/cor como estavam) */
export interface OrderKitContent {
  productId: string
  name: string
  colorName: string | null
  colorHex: string | null
  quantity: number
  /** true = cor escolhida pela cliente */
  chosen: boolean
}

/** Foto do item no momento da compra */
export interface OrderItem {
  /** Identifica a linha: id do produto, ou produto + cores escolhidas (o mesmo kit pode vir em 2 linhas) */
  lineKey: string
  /** O que vem em 1 unidade do kit (null = item comum) */
  kitContents: OrderKitContent[] | null
  productId: string
  productName: string
  sku: string
  imageUrl: string
  unitPriceCents: Cents
  quantity: number
}

export interface OrderTotals {
  subtotalCents: Cents
  discountCents: Cents
  shippingCents: Cents
  totalCents: Cents
}

/** Frete do pedido. Os detalhes são null em pedidos anteriores à Frenet (frete fixo). */
export interface OrderShipping {
  /** Código do serviço na transportadora */
  id: string
  label: string
  carrier: string | null
  carrierCode: string | null
  service: string | null
  deliveryDays: number | null
  /** Preço cotado na transportadora (o que a loja paga; a cliente pode ter tido frete grátis) */
  quotedPriceCents: Cents | null
}

export interface OrderProps {
  id: string
  number: number
  status: OrderStatus
  customer: Customer
  shippingAddress: ShippingAddress
  shippingOption: OrderShipping
  couponCode: string | null
  /** Cliente pediu embalagem de Natal */
  giftWrap: boolean
  items: OrderItem[]
  totals: OrderTotals
  /** Entregue / recebido pela cliente (marcado no dashboard). Some da fila principal. */
  deliveredAt: Date | null
  /** Ocultado à mão no dashboard (ex.: pedido de teste). Some da fila e dos indicadores. */
  hiddenAt: Date | null
  /** Última troca de itens feita no dashboard (cor/produto a pedido da cliente) */
  itemsEditedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/** Limite por item numa edição pelo dashboard */
export const MAX_ITEM_QUANTITY = 99

/** Pedido (agregado). Nasce aguardando pagamento; o gateway muda o status depois. */
export class Order {
  private constructor(private readonly props: OrderProps) {}

  static place(input: Omit<OrderProps, 'id' | 'status' | 'deliveredAt' | 'hiddenAt' | 'itemsEditedAt' | 'createdAt' | 'updatedAt'>): Order {
    const now = new Date()
    return new Order({
      ...input,
      id: randomUUID(),
      status: OrderStatus.AGUARDANDO_PAGAMENTO,
      deliveredAt: null,
      hiddenAt: null,
      itemsEditedAt: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  static restore(props: OrderProps): Order {
    return new Order(props)
  }

  get id() { return this.props.id }
  get number() { return this.props.number }
  get status() { return this.props.status }
  get customer() { return this.props.customer }
  get shippingAddress() { return this.props.shippingAddress }
  get shippingOption() { return this.props.shippingOption }
  get couponCode() { return this.props.couponCode }
  get giftWrap() { return this.props.giftWrap }
  get items(): readonly OrderItem[] { return this.props.items }
  get totals() { return this.props.totals }
  get deliveredAt() { return this.props.deliveredAt }
  get hiddenAt() { return this.props.hiddenAt }
  get itemsEditedAt() { return this.props.itemsEditedAt }
  get itemCount() { return this.props.items.reduce((s, i) => s + i.quantity, 0) }
  get createdAt() { return this.props.createdAt }
  get updatedAt() { return this.props.updatedAt }

  get isAwaitingPayment() { return this.props.status === OrderStatus.AGUARDANDO_PAGAMENTO }

  /** Pagamento confirmado pelo gateway. Idempotente; pedido cancelado não volta a ser pago. */
  markPaid(): boolean {
    if (!this.isAwaitingPayment) return false
    this.props.status = OrderStatus.PAGO
    this.props.updatedAt = new Date()
    return true
  }

  /** Entregue / recebido pela cliente: sai da fila principal. Só pedido pago. Idempotente. */
  markDelivered(): boolean {
    if (this.props.status !== OrderStatus.PAGO) throw new OrderNotPaidError()
    if (this.props.deliveredAt) return false
    this.props.deliveredAt = new Date()
    this.props.updatedAt = new Date()
    return true
  }

  /** Oculta da fila principal sem marcar como entregue (ex.: pedido de teste). Qualquer status. Idempotente. */
  hide(): boolean {
    if (this.props.hiddenAt) return false
    this.props.hiddenAt = new Date()
    this.props.updatedAt = new Date()
    return true
  }

  /**
   * "Desocultar": devolve o pedido à fila ativa. Desfaz o oculto e também o entregue
   * (marcado por engano), senão ele continuaria fora da fila.
   */
  unhide(): boolean {
    if (!this.props.hiddenAt && !this.props.deliveredAt) return false
    this.props.hiddenAt = null
    this.props.deliveredAt = null
    this.props.updatedAt = new Date()
    return true
  }

  /**
   * Troca os itens a pedido da cliente (outra cor/produto, quantidade) e recalcula os valores.
   * Frete fica como foi cobrado; o desconto é recalculado por `discountFor` (nunca maior que o subtotal).
   */
  replaceItems(items: OrderItem[], discountFor: (subtotalCents: Cents) => Cents): void {
    if (this.props.status === OrderStatus.CANCELADO) throw new OrderCancelledError()
    Order.validateItems(items)

    const subtotalCents = items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0)
    const discountCents = Math.min(Math.max(discountFor(subtotalCents), 0), subtotalCents)
    const shippingCents = this.props.totals.shippingCents
    this.props.items = items.map((i) => ({ ...i }))
    this.props.totals = { subtotalCents, discountCents, shippingCents, totalCents: subtotalCents - discountCents + shippingCents }
    this.props.itemsEditedAt = new Date()
    this.props.updatedAt = new Date()
  }

  private static validateItems(items: OrderItem[]) {
    if (items.length === 0) throw new InvalidOrderItemsError('O pedido precisa de pelo menos 1 item.')
    const keys = new Set(items.map((i) => i.lineKey))
    if (keys.size !== items.length) throw new InvalidOrderItemsError('O mesmo produto aparece duas vezes. Junte numa linha só.')
    for (const i of items) {
      if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > MAX_ITEM_QUANTITY) {
        throw new InvalidOrderItemsError(`Quantidade de "${i.productName}" deve ser de 1 a ${MAX_ITEM_QUANTITY}.`)
      }
      if (!Number.isInteger(i.unitPriceCents) || i.unitPriceCents < 0) throw new InvalidOrderItemsError('Preço inválido.')
    }
  }

  /** Pagamento estornado/devolvido: o pedido deixa de valer. */
  cancel(): boolean {
    if (this.props.status === OrderStatus.CANCELADO) return false
    this.props.status = OrderStatus.CANCELADO
    this.props.updatedAt = new Date()
    return true
  }
}
