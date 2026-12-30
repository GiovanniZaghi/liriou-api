import { Injectable } from '@nestjs/common'
import type { UseCase } from '../../../shared/application/use-case'
import type { Cents } from '../../../shared/domain/money'
import { CouponRepository } from '../../coupons/domain/coupon.repository'
import { KitContentsLoader } from '../../products/application/kit-contents'
import { KitSelectionError } from '../../products/domain/kit-composition'
import { StockUnavailableError } from '../../products/domain/order-stock'
import { ProductRepository } from '../../products/domain/product.repository'
import type { Order, OrderItem } from '../domain/order'
import {
  InvalidOrderItemsError,
  OrderItemsOutOfStockError,
  OrderNotFoundError,
  OrderProductUnavailableError,
} from '../domain/order.errors'
import { OrderRepository } from '../domain/order.repository'
import { OrderLifecycle } from './order-lifecycle'

export interface EditOrderItemsInput {
  orderId: string
  /** lineKey = linha que já estava no pedido (mantém preço e cores do kit); sem ela, entra como item novo */
  items: { lineKey?: string; productId: string; quantity: number }[]
  /** true = só calcula como fica (prévia na tela), sem gravar */
  dryRun?: boolean
}

export interface EditOrderItemsResult {
  order: Order
  previousTotalCents: Cents
  saved: boolean
}

/**
 * Troca de cor/produto a pedido da cliente.
 * - Item que já estava no pedido mantém o preço pago (e as cores do kit); item novo entra com o preço atual do estoque.
 * - Kit com cores à escolha da cliente não entra como item novo pelo painel (não há como escolher as cores aqui).
 * - Cupom do pedido é reaplicado sobre o novo subtotal (se o cupom não existir mais, mantém o desconto já dado).
 * - Frete não muda. O estoque acompanha só a diferença: pedido aguardando pagamento reserva/libera,
 *   pedido pago baixa/devolve. Falta de saldo para o que entrou recusa a troca.
 */
@Injectable()
export class EditOrderItemsUseCase implements UseCase<EditOrderItemsInput, EditOrderItemsResult> {
  constructor(
    private readonly orders: OrderRepository,
    private readonly products: ProductRepository,
    private readonly coupons: CouponRepository,
    private readonly kits: KitContentsLoader,
    private readonly lifecycle: OrderLifecycle,
  ) {}

  async execute({ orderId, items, dryRun = false }: EditOrderItemsInput): Promise<EditOrderItemsResult> {
    const order = await this.orders.findById(orderId)
    if (!order) throw new OrderNotFoundError()

    const current = new Map(order.items.map((i) => [i.lineKey, i]))
    const keptOf = (i: EditOrderItemsInput['items'][number]) => {
      const kept = current.get(i.lineKey ?? i.productId)
      return kept && kept.productId === i.productId ? kept : null
    }
    const newIds = [...new Set(items.filter((i) => !keptOf(i)).map((i) => i.productId))]
    const [products, kits] = await Promise.all([
      this.products.findByIds(newIds),
      this.kits.load(newIds.map((productId) => ({ productId, selections: [] }))),
    ])
    const found = new Map(products.map((p) => [p.id, p]))
    if (newIds.some((id) => !found.has(id))) throw new OrderProductUnavailableError()

    const lines: OrderItem[] = items.map((i) => {
      const kept = keptOf(i)
      if (kept) return { ...kept, quantity: i.quantity }
      const p = found.get(i.productId)!
      let contents
      try {
        contents = kits.contentsFor(p.id, [])
      } catch (err) {
        if (!(err instanceof KitSelectionError)) throw err
        throw new InvalidOrderItemsError(`"${p.name}" tem cores à escolha da cliente: peça para ela comprar pela loja.`)
      }
      return {
        lineKey: p.id,
        kitContents: contents
          ? contents.map((c) => ({
              productId: c.product.id,
              name: c.product.name,
              colorName: c.product.colorName,
              colorHex: c.product.colorHex,
              quantity: c.quantity,
              chosen: false,
            }))
          : null,
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        imageUrl: p.imageUrl,
        unitPriceCents: p.priceCents,
        quantity: i.quantity,
      }
    })

    const previousTotalCents = order.totals.totalCents
    const previousDiscount = order.totals.discountCents
    const coupon = order.couponCode ? await this.coupons.findByCode(order.couponCode) : null
    const discountFor = (subtotal: Cents) => (coupon ? coupon.discountFor(subtotal) : previousDiscount)

    if (dryRun) {
      order.replaceItems(lines, discountFor)
      return { order, previousTotalCents, saved: false }
    }
    try {
      const saved = await this.lifecycle.replaceItems(orderId, (locked) => locked.replaceItems(lines, discountFor))
      return { order: saved, previousTotalCents, saved: true }
    } catch (err) {
      if (!(err instanceof StockUnavailableError)) throw err
      const missing = new Set(err.productIds)
      const names = lines.flatMap((l) =>
        missing.has(l.productId) ? [l.productName] : (l.kitContents ?? []).filter((c) => missing.has(c.productId)).map((c) => c.name),
      )
      throw new OrderItemsOutOfStockError([...new Set(names)])
    }
  }
}
