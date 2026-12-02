import { randomUUID } from 'node:crypto'
import { ValidationError } from '../../../shared/domain/domain-error'

/**
 * Moderação: toda avaliação nasce pendente. Só as aprovadas aparecem no anúncio do produto.
 * A loja pode mudar de ideia depois (aprovar uma recusada ou tirar do ar uma aprovada).
 */
export enum ReviewStatus {
  PENDENTE = 'pendente',
  APROVADA = 'aprovada',
  RECUSADA = 'recusada',
}

export const REVIEW_COMMENT_MAX = 400

export interface ReviewProps {
  id: string
  /** Uma avaliação por pedido */
  orderId: string
  /** 1 a 5 estrelas */
  rating: number
  comment: string | null
  status: ReviewStatus
  moderatedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/** Avaliação do pedido feita pela cliente depois da entrega. */
export class Review {
  private constructor(private readonly props: ReviewProps) {}

  static submit(input: { orderId: string; rating: number; comment?: string | null }): Review {
    const comment = input.comment?.trim().replace(/\s+/g, ' ') || null
    const errors: Record<string, string> = {}
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) errors.rating = 'Escolha de 1 a 5 estrelas'
    if (comment && comment.length > REVIEW_COMMENT_MAX) errors.comment = `Use até ${REVIEW_COMMENT_MAX} caracteres`
    if (Object.keys(errors).length) throw new ValidationError(errors)

    const now = new Date()
    return new Review({
      id: randomUUID(),
      orderId: input.orderId,
      rating: input.rating,
      comment,
      status: ReviewStatus.PENDENTE,
      moderatedAt: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  static restore(props: ReviewProps): Review {
    return new Review(props)
  }

  get id() { return this.props.id }
  get orderId() { return this.props.orderId }
  get rating() { return this.props.rating }
  get comment() { return this.props.comment }
  get status() { return this.props.status }
  get isPublished() { return this.props.status === ReviewStatus.APROVADA }

  /** Aprovar (aparece no anúncio) ou recusar (fica só no painel). Idempotente. */
  moderate(decision: ReviewStatus.APROVADA | ReviewStatus.RECUSADA): boolean {
    if (this.props.status === decision) return false
    const now = new Date()
    this.props.status = decision
    this.props.moderatedAt = now
    this.props.updatedAt = now
    return true
  }

  toSnapshot(): ReviewProps {
    return { ...this.props }
  }
}
