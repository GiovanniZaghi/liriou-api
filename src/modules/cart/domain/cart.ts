import { createHash, randomUUID } from 'node:crypto'
import { BusinessRuleError, ValidationError } from '../../../shared/domain/domain-error'
import type { Customer, ShippingAddress } from './checkout-data'

export const MAX_QUANTITY_PER_ITEM = 20
export const MAX_DISTINCT_ITEMS = 30

/** Até onde a cliente chegou no checkout (ordem importa: cada etapa pressupõe a anterior). */
export enum CheckoutStage {
  /** Só montou a sacola */
  CART = 'cart',
  /** Concluiu a identificação (nome, e-mail, CPF, telefone) */
  IDENTIFIED = 'identified',
  /** Concluiu a entrega (endereço + frete) e está na revisão */
  DELIVERY = 'delivery',
  /** Finalizou: virou pedido */
  ORDERED = 'ordered',
}

/** Cor escolhida para uma unidade de uma parte do kit */
export interface CartSelection {
  componentId: string
  productId: string
}

export interface CartLine {
  /** Identifica a linha: o id do produto para itens comuns; kit com cores escolhidas = produto + combinação */
  key: string
  productId: string
  quantity: number
  /** Cores escolhidas (só kits com escolha; vazio nos demais) */
  selections: CartSelection[]
  addedAt: Date
}

/** Mesma combinação de cores = mesma linha (soma a quantidade); outra combinação = outra linha. */
export function cartLineKey(productId: string, selections: readonly CartSelection[]): string {
  if (!selections.length) return productId
  const canonical = [...selections]
    .map((s) => `${s.componentId}=${s.productId}`)
    .sort()
    .join(',')
  return `${productId}:${createHash('sha256').update(canonical).digest('hex').slice(0, 16)}`
}

/** Frete cotado e escolhido pela cliente (o preço vem da transportadora, nunca do front). */
export interface SelectedShipping {
  serviceCode: string
  carrier: string
  carrierCode: string
  service: string
  priceCents: number
  deliveryDays: number
  /** CEP usado na cotação */
  cep: string
}

export interface CartProps {
  id: string
  lines: CartLine[]
  couponCode: string | null
  shipping: SelectedShipping | null
  /** Cliente pediu embalagem de Natal */
  giftWrap: boolean
  stage: CheckoutStage
  customer: Customer | null
  shippingAddress: ShippingAddress | null
  identifiedAt: Date | null
  deliveryAt: Date | null
  orderId: string | null
  orderedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export class CartAlreadyOrderedError extends BusinessRuleError {
  constructor() {
    super('Esta sacola já virou um pedido', 'CART_ALREADY_ORDERED')
  }
}

/**
 * Sacola de compras + sessão de checkout (agregado).
 * Sabe só de ids/quantidades; preço vem do catálogo na hora de exibir.
 */
export class Cart {
  private constructor(private props: CartProps) {}

  static create(): Cart {
    const now = new Date()
    return new Cart({
      id: randomUUID(),
      lines: [],
      couponCode: null,
      shipping: null,
      giftWrap: false,
      stage: CheckoutStage.CART,
      customer: null,
      shippingAddress: null,
      identifiedAt: null,
      deliveryAt: null,
      orderId: null,
      orderedAt: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  static restore(props: CartProps): Cart {
    return new Cart(props)
  }

  line(key: string): CartLine | null {
    return this.props.lines.find((l) => l.key === key) ?? null
  }

  quantityOf(key: string): number {
    return this.line(key)?.quantity ?? 0
  }

  /** Soma `quantity` à linha deste produto + combinação de cores (cria a linha se não existir). Devolve a linha. */
  addLine(productId: string, selections: readonly CartSelection[], quantity: number): CartLine {
    const key = cartLineKey(productId, selections)
    const next = this.quantityOf(key) + quantity
    if (!this.line(key)) {
      this.assertQuantity(next)
      if (this.props.lines.length >= MAX_DISTINCT_ITEMS) throw new ValidationError({ productId: 'A sacola atingiu o limite de itens' })
      this.assertOpen()
      const ordered = [...selections].map(({ componentId, productId: id }) => ({ componentId, productId: id }))
      this.changeLines([...this.props.lines, { key, productId, quantity: next, selections: ordered, addedAt: new Date() }])
    } else {
      this.setQuantity(key, next)
    }
    return this.line(key)!
  }

  /**
   * Define a quantidade exata da linha; 0 remove.
   * Uma chave que ainda não está na sacola é tratada como item comum (chave = id do produto).
   */
  setQuantity(key: string, quantity: number): void {
    this.assertOpen()
    this.assertQuantity(quantity)
    if (quantity === 0) return this.removeItem(key)

    const existing = this.line(key)
    if (!existing) {
      this.addLine(key, [], quantity)
      return
    }
    this.changeLines(this.props.lines.map((l) => (l.key === key ? { ...l, quantity } : l)))
  }

  removeItem(key: string): void {
    this.assertOpen()
    this.changeLines(this.props.lines.filter((l) => l.key !== key))
  }

  private assertQuantity(quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY_PER_ITEM) {
      throw new ValidationError({ quantity: `Quantidade deve ser entre 0 e ${MAX_QUANTITY_PER_ITEM}` })
    }
  }

  /** Remove itens cujo produto saiu do catálogo. Retorna true se algo mudou. */
  pruneUnavailable(isAvailable: (line: CartLine) => boolean): boolean {
    if (this.isOrdered) return false
    const lines = this.props.lines.filter((l) => isAvailable(l))
    if (lines.length === this.props.lines.length) return false
    this.changeLines(lines)
    return true
  }

  applyCoupon(code: string): void {
    this.assertOpen()
    this.touch({ couponCode: code })
  }

  removeCoupon(): void {
    this.assertOpen()
    this.touch({ couponCode: null })
  }

  selectShipping(shipping: SelectedShipping): void {
    this.assertOpen()
    this.touch({ shipping })
  }

  /** Marca/desmarca a embalagem de Natal (não mexe no frete nem nos itens). */
  setGiftWrap(wanted: boolean): void {
    this.assertOpen()
    this.touch({ giftWrap: wanted })
  }

  // ─── Checkout ───────────────────────────────────────────────────────────────

  /** Etapa 1 concluída. Reenviar a identificação não faz a etapa regredir. */
  identify(customer: Customer): void {
    this.assertOpen()
    this.touch({
      customer,
      identifiedAt: this.props.identifiedAt ?? new Date(),
      stage: this.stageAtLeast(CheckoutStage.IDENTIFIED),
    })
  }

  /** Etapa 2 concluída (exige identificação). */
  setDelivery(address: ShippingAddress, shipping: SelectedShipping): void {
    this.assertOpen()
    if (!this.props.customer) throw new ValidationError({ customer: 'Identifique-se antes de informar a entrega' })
    this.touch({
      shippingAddress: address,
      shipping,
      deliveryAt: this.props.deliveryAt ?? new Date(),
      stage: this.stageAtLeast(CheckoutStage.DELIVERY),
    })
  }

  /** Virou pedido: a sacola fica congelada como histórico da compra. */
  markOrdered(orderId: string): void {
    this.assertOpen()
    this.touch({ orderId, orderedAt: new Date(), stage: CheckoutStage.ORDERED })
  }

  get id() { return this.props.id }
  get lines(): readonly CartLine[] { return this.props.lines }
  get couponCode() { return this.props.couponCode }
  get shipping() { return this.props.shipping }
  get giftWrap() { return this.props.giftWrap }
  get shippingOptionId() { return this.props.shipping?.serviceCode ?? null }
  get itemCount() { return this.props.lines.reduce((sum, l) => sum + l.quantity, 0) }
  get stage() { return this.props.stage }
  get customer() { return this.props.customer }
  get shippingAddress() { return this.props.shippingAddress }
  get identifiedAt() { return this.props.identifiedAt }
  get deliveryAt() { return this.props.deliveryAt }
  get orderId() { return this.props.orderId }
  get orderedAt() { return this.props.orderedAt }
  get isOrdered() { return this.props.stage === CheckoutStage.ORDERED }
  get createdAt() { return this.props.createdAt }
  get updatedAt() { return this.props.updatedAt }

  toSnapshot(): Readonly<CartProps> {
    return { ...this.props, lines: [...this.props.lines] }
  }

  private stageAtLeast(stage: CheckoutStage): CheckoutStage {
    const order = [CheckoutStage.CART, CheckoutStage.IDENTIFIED, CheckoutStage.DELIVERY, CheckoutStage.ORDERED]
    return order.indexOf(this.props.stage) > order.indexOf(stage) ? this.props.stage : stage
  }

  private assertOpen() {
    if (this.isOrdered) throw new CartAlreadyOrderedError()
  }

  /** Itens mudaram: peso e valor mudam, então a cotação de frete deixa de valer. */
  private changeLines(lines: CartLine[]) {
    this.touch({ lines, shipping: null })
  }

  private touch(changes: Partial<CartProps>) {
    this.props = { ...this.props, ...changes, updatedAt: new Date() }
  }
}
