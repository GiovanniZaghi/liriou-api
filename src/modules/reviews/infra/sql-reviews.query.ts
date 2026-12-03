import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { pageOffset, type PageRequest } from '../../../shared/application/pagination'
import {
  ReviewsQuery,
  type AdminReviewFilters,
  type AdminReviewRow,
  type ProductReviews,
  type ReviewCounts,
} from '../application/reviews.query'
import { ReviewStatus } from '../domain/review'

/** Quantas avaliações o anúncio mostra (a média considera todas) */
const PUBLIC_LIMIT = 12

/** "Ana Beatriz Souza" → "Ana S." */
export function shortName(full: string) {
  const parts = full.trim().split(/\s+/)
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

@Injectable()
export class SqlReviewsQuery extends ReviewsQuery {
  constructor(@InjectDataSource() private readonly db: DataSource) {
    super()
  }

  async listAdmin({ status }: AdminReviewFilters, page: PageRequest) {
    const params: unknown[] = []
    const where = status ? `WHERE r.status = $${params.push(status)}` : ''
    const [{ total }]: { total: string }[] = await this.db.query(
      `SELECT count(*) AS total FROM order_reviews r ${where}`,
      params,
    )
    const rows: (Omit<AdminReviewRow, 'orderNumber' | 'rating'> & { orderNumber: string; rating: string })[] =
      await this.db.query(
        `SELECT r.id, r.order_id AS "orderId", o.number AS "orderNumber", o.customer_name AS "customerName",
                r.rating, r.comment, r.status, r.moderated_at AS "moderatedAt", r.created_at AS "createdAt",
                (SELECT json_agg(json_build_object('name', i.product_name, 'image', i.image_url) ORDER BY i.product_name)
                   FROM order_items i WHERE i.order_id = o.id) AS products
           FROM order_reviews r
           JOIN orders o ON o.id = r.order_id
           ${where}
          ORDER BY (r.status = 'pendente') DESC, r.created_at DESC
          LIMIT $${params.push(page.pageSize)} OFFSET $${params.push(pageOffset(page))}`,
        params,
      )
    return {
      items: rows.map((r) => ({ ...r, orderNumber: Number(r.orderNumber), rating: Number(r.rating), products: r.products ?? [] })),
      total: Number(total),
      ...page,
    }
  }

  async counts(): Promise<ReviewCounts> {
    const rows: { status: ReviewStatus; n: string }[] = await this.db.query(
      `SELECT status, count(*) AS n FROM order_reviews GROUP BY status`,
    )
    const counts: ReviewCounts = { pendente: 0, aprovada: 0, recusada: 0 }
    for (const r of rows) counts[r.status] = Number(r.n)
    return counts
  }

  async publishedForProduct(slug: string): Promise<ProductReviews> {
    const rows: { id: string; customer_name: string; rating: string; comment: string | null; created_at: Date }[] =
      await this.db.query(
        `SELECT r.id, o.customer_name, r.rating, r.comment, r.created_at
           FROM order_reviews r
           JOIN orders o ON o.id = r.order_id
          WHERE r.status = $1
            -- O produto ou qualquer cor do mesmo modelo (a avaliação vale para o modelo todo)
            AND EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id
                          JOIN products t ON t.slug = $2
                         WHERE i.order_id = o.id
                           AND (p.id = t.id OR (t.group_id IS NOT NULL AND p.group_id = t.group_id)))
          ORDER BY (r.comment IS NOT NULL) DESC, r.created_at DESC`,
        [ReviewStatus.APROVADA, slug],
      )
    const count = rows.length
    const average = count ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / count) * 10) / 10 : null
    return {
      average,
      count,
      reviews: rows.slice(0, PUBLIC_LIMIT).map((r) => ({
        id: r.id,
        authorName: shortName(r.customer_name),
        rating: Number(r.rating),
        comment: r.comment,
        createdAt: r.created_at,
      })),
    }
  }
}
