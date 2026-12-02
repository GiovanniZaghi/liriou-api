import { Injectable } from '@nestjs/common'
import type { Paginated, PageRequest } from '../../../shared/application/pagination'
import type { UseCase } from '../../../shared/application/use-case'
import { CustomerOrdersQuery } from '../../orders/application/customer-orders.query'
import { FulfillmentStage } from '../../orders/domain/fulfillment'
import { OrderNotFoundError } from '../../orders/domain/order.errors'
import { Review, ReviewStatus } from '../domain/review'
import { OrderNotDeliveredError, ReviewAlreadySentError, ReviewNotFoundError } from '../domain/review.errors'
import { ReviewRepository } from '../domain/review.repository'
import {
  ReviewsQuery,
  type AdminReviewFilters,
  type AdminReviewRow,
  type ProductReviews,
  type ReviewCounts,
} from './reviews.query'

export interface SubmitReviewInput {
  /** Da sessão da cliente: só avalia pedido próprio */
  cpf: string
  orderNumber: number
  rating: number
  comment?: string | null
}

/** A cliente avalia o pedido depois de Entregue. Uma vez por pedido; vai para a moderação. */
@Injectable()
export class SubmitReviewUseCase implements UseCase<SubmitReviewInput, Review> {
  constructor(
    private readonly orders: CustomerOrdersQuery,
    private readonly reviews: ReviewRepository,
  ) {}

  async execute({ cpf, orderNumber, rating, comment }: SubmitReviewInput) {
    const order = await this.orders.findOne(cpf, orderNumber)
    if (!order) throw new OrderNotFoundError()
    if (order.stage !== FulfillmentStage.ENTREGUE) throw new OrderNotDeliveredError()
    if (await this.reviews.existsForOrder(order.id)) throw new ReviewAlreadySentError()

    const review = Review.submit({ orderId: order.id, rating, comment })
    await this.reviews.create(review)
    return review
  }
}

@Injectable()
export class ListAdminReviewsUseCase
  implements UseCase<{ filters: AdminReviewFilters; page: PageRequest }, Paginated<AdminReviewRow> & { counts: ReviewCounts }>
{
  constructor(private readonly reviews: ReviewsQuery) {}

  async execute({ filters, page }: { filters: AdminReviewFilters; page: PageRequest }) {
    const [list, counts] = await Promise.all([this.reviews.listAdmin(filters, page), this.reviews.counts()])
    return { ...list, counts }
  }
}

/** Aprovar (vai para o anúncio) ou recusar (fica só no painel). */
@Injectable()
export class ModerateReviewUseCase
  implements UseCase<{ id: string; decision: ReviewStatus.APROVADA | ReviewStatus.RECUSADA }, void>
{
  constructor(private readonly reviews: ReviewRepository) {}

  async execute({ id, decision }: { id: string; decision: ReviewStatus.APROVADA | ReviewStatus.RECUSADA }) {
    const review = await this.reviews.findById(id)
    if (!review) throw new ReviewNotFoundError()
    if (review.moderate(decision)) await this.reviews.updateStatus(review)
  }
}

@Injectable()
export class GetProductReviewsUseCase implements UseCase<string, ProductReviews> {
  constructor(private readonly reviews: ReviewsQuery) {}

  execute(slug: string) {
    return this.reviews.publishedForProduct(slug)
  }
}
