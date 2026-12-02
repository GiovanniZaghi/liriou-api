import { ValidationError } from '../../../shared/domain/domain-error'
import { Review, REVIEW_COMMENT_MAX, ReviewStatus } from './review'

const orderId = '7b0f3c1e-1d2a-4c55-9a51-2b7e0d1f4a10'

describe('Review', () => {
  it('nasce pendente, com o comentário limpo', () => {
    const r = Review.submit({ orderId, rating: 5, comment: '  Amei   o cetim!  ' })
    expect(r.status).toBe(ReviewStatus.PENDENTE)
    expect(r.comment).toBe('Amei o cetim!')
    expect(r.isPublished).toBe(false)
  })

  it('comentário é opcional', () => {
    expect(Review.submit({ orderId, rating: 4, comment: '   ' }).comment).toBeNull()
    expect(Review.submit({ orderId, rating: 4 }).comment).toBeNull()
  })

  it('valida estrelas (1 a 5, inteiro) e o tamanho do comentário', () => {
    expect(() => Review.submit({ orderId, rating: 0 })).toThrow(ValidationError)
    expect(() => Review.submit({ orderId, rating: 6 })).toThrow(ValidationError)
    expect(() => Review.submit({ orderId, rating: 3.5 })).toThrow(ValidationError)
    expect(() => Review.submit({ orderId, rating: 5, comment: 'a'.repeat(REVIEW_COMMENT_MAX + 1) })).toThrow(ValidationError)
  })

  it('aprovar publica; recusar tira do ar; repetir não muda nada', () => {
    const r = Review.submit({ orderId, rating: 5 })
    expect(r.moderate(ReviewStatus.APROVADA)).toBe(true)
    expect(r.isPublished).toBe(true)
    expect(r.moderate(ReviewStatus.APROVADA)).toBe(false)
    expect(r.moderate(ReviewStatus.RECUSADA)).toBe(true)
    expect(r.isPublished).toBe(false)
    expect(r.toSnapshot().moderatedAt).toBeInstanceOf(Date)
  })
})
