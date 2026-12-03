import { Injectable } from '@nestjs/common'
import type { UseCase } from '../../../shared/application/use-case'
import type { Cents } from '../../../shared/domain/money'
import { CouponRepository } from '../../coupons/domain/coupon.repository'
import { ProductRepository } from '../../products/domain/product.repository'
import type { Order, OrderItem } from '../domain/order'
import { OrderNotFoundError, OrderProductUnavailableError } from '../domain/order.errors'
import { OrderRepository } from '../domain/order.repository'

export interface EditOrderItemsInput {
  orderId: string
  items: { productId: string; quantity: number }[]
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
 * - Item que já estava no pedido mantém o preço pago; item novo entra com o preço atual do estoque.
 * - Cupom do pedido é reaplicado sobre o novo subtotal (se o cupom não existir mais, mantém o desconto já dado).
 * - Frete não muda. Estoque não é movimentado aqui (como na compra, a baixa é pelo painel de Estoque).
 */
@Injectable()
export class EditOrderItemsUseCase implements UseCase<EditOrderItemsInput, EditOrderItemsResult> {
  constructor(
    private readonly orders: OrderRepository,
    private readonly products: ProductRepository,
    private readonly coupons: CouponRepository,
  ) {}

  async execute({ orderId, items, dryRun = false }: EditOrderItemsInput): Promise<EditOrderItemsResult> {
    const order = await this.orders.findById(orderId)
    if (!order) throw new OrderNotFoundError()

    const current = new Map(order.items.map((i) => [i.productId, i]))
    const newIds = [...new Set(items.map((i) => i.productId).filter((id) => !current.has(id)))]
    const found = new Map((await this.products.findByIds(newIds)).map((p) => [p.id, p]))
    const missing = newIds.find((id) => !found.has(id))
    if (missing) throw new OrderProductUnavailableError()

    const lines: OrderItem[] = items.map(({ productId, quantity }) => {
      const kept = current.get(productId)
      if (kept) return { ...kept, quantity }
      const p = found.get(productId)!
      return {
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        imageUrl: p.imageUrl,
        unitPriceCents: p.priceCents,
        quantity,
      }
    })

    const previousTotalCents = order.totals.totalCents
    const previousDiscount = order.totals.discountCents
    const coupon = order.couponCode ? await this.coupons.findByCode(order.couponCode) : null
    order.replaceItems(lines, (subtotal) => (coupon ? coupon.discountFor(subtotal) : previousDiscount))

    if (!dryRun) await this.orders.save(order)
    return { order, previousTotalCents, saved: !dryRun }
  }
}
