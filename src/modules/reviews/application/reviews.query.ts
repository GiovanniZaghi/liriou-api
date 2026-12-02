import type { Paginated, PageRequest } from '../../../shared/application/pagination'
import type { ReviewStatus } from '../domain/review'

/** Linha da moderação no dashboard */
export interface AdminReviewRow {
  id: string
  orderId: string
  orderNumber: number
  customerName: string
  rating: number
  comment: string | null
  status: ReviewStatus
  products: { name: string; image: string }[]
  moderatedAt: Date | null
  createdAt: Date
}

export interface AdminReviewFilters {
  status?: ReviewStatus
}

export type ReviewCounts = Record<ReviewStatus, number>

/** Avaliação publicada no anúncio: nome curto ("Ana S."), nunca dados de contato */
export interface PublicReview {
  id: string
  authorName: string
  rating: number
  comment: string | null
  createdAt: Date
}

export interface ProductReviews {
  /** Média com 1 casa decimal (null sem avaliações) */
  average: number | null
  count: number
  reviews: PublicReview[]
}

/** Lado de leitura das avaliações (SQL direto, cruza pedidos e produtos). */
export abstract class ReviewsQuery {
  abstract listAdmin(filters: AdminReviewFilters, page: PageRequest): Promise<Paginated<AdminReviewRow>>
  abstract counts(): Promise<ReviewCounts>
  /** Só aprovadas, de pedidos que tinham o produto */
  abstract publishedForProduct(slug: string): Promise<ProductReviews>
}
