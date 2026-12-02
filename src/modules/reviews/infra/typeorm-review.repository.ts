import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { QueryFailedError, Repository } from 'typeorm'
import { Review } from '../domain/review'
import { ReviewAlreadySentError } from '../domain/review.errors'
import { ReviewRepository } from '../domain/review.repository'
import { ReviewOrmEntity } from './review.orm-entity'

const UNIQUE_VIOLATION = '23505'

@Injectable()
export class TypeOrmReviewRepository extends ReviewRepository {
  constructor(@InjectRepository(ReviewOrmEntity) private readonly repo: Repository<ReviewOrmEntity>) {
    super()
  }

  async findById(id: string) {
    const row = await this.repo.findOneBy({ id })
    return row ? Review.restore({ ...row, rating: Number(row.rating) }) : null
  }

  existsForOrder(orderId: string) {
    return this.repo.existsBy({ orderId })
  }

  async create(review: Review) {
    try {
      await this.repo.insert(Object.assign(new ReviewOrmEntity(), review.toSnapshot()))
    } catch (err) {
      if (err instanceof QueryFailedError && (err.driverError as { code?: string })?.code === UNIQUE_VIOLATION) {
        throw new ReviewAlreadySentError()
      }
      throw err
    }
  }

  async updateStatus(review: Review) {
    const { status, moderatedAt, updatedAt } = review.toSnapshot()
    await this.repo.update({ id: review.id }, { status, moderatedAt, updatedAt })
  }
}
