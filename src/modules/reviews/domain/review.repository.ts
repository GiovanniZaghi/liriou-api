import type { Review } from './review'

export abstract class ReviewRepository {
  abstract findById(id: string): Promise<Review | null>
  abstract existsForOrder(orderId: string): Promise<boolean>
  /** Lança ReviewAlreadySentError se o pedido já tiver avaliação (corrida entre dois envios) */
  abstract create(review: Review): Promise<void>
  abstract updateStatus(review: Review): Promise<void>
}
