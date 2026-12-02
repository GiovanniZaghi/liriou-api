import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuthModule } from '../auth/auth.module'
import { OrdersModule } from '../orders/orders.module'
import { ReviewsQuery } from './application/reviews.query'
import {
  GetProductReviewsUseCase,
  ListAdminReviewsUseCase,
  ModerateReviewUseCase,
  SubmitReviewUseCase,
} from './application/reviews.use-cases'
import { ReviewRepository } from './domain/review.repository'
import { ReviewOrmEntity } from './infra/review.orm-entity'
import { SqlReviewsQuery } from './infra/sql-reviews.query'
import { TypeOrmReviewRepository } from './infra/typeorm-review.repository'
import {
  AdminReviewsController,
  CustomerReviewsController,
  ProductReviewsController,
} from './presentation/http/reviews.controllers'

/** Avaliações dos pedidos: a cliente envia após a entrega, a loja aprova e elas vão para o anúncio. */
@Module({
  imports: [TypeOrmModule.forFeature([ReviewOrmEntity]), OrdersModule, AuthModule],
  controllers: [CustomerReviewsController, AdminReviewsController, ProductReviewsController],
  providers: [
    { provide: ReviewRepository, useClass: TypeOrmReviewRepository },
    { provide: ReviewsQuery, useClass: SqlReviewsQuery },
    SubmitReviewUseCase,
    ListAdminReviewsUseCase,
    ModerateReviewUseCase,
    GetProductReviewsUseCase,
  ],
})
export class ReviewsModule {}
