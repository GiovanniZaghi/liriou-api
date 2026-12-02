import { Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'
import { isoDate } from '../../../../shared/presentation/http/format'
import { presentPaginated } from '../../../../shared/presentation/http/paginated.presenter'
import { PaginationQueryDto } from '../../../../shared/presentation/http/pagination-query.dto'
import { JwtAuthGuard } from '../../../auth/presentation/http/jwt-auth.guard'
import type { CustomerSession } from '../../../orders/domain/customer-session'
import { CurrentCustomer, CustomerAuthGuard } from '../../../orders/presentation/http/customer-auth.guard'
import type { AdminReviewRow } from '../../application/reviews.query'
import {
  GetProductReviewsUseCase,
  ListAdminReviewsUseCase,
  ModerateReviewUseCase,
  SubmitReviewUseCase,
} from '../../application/reviews.use-cases'
import { REVIEW_COMMENT_MAX, ReviewStatus } from '../../domain/review'

export class SubmitReviewDto {
  /** 1 a 5 estrelas */
  @IsInt({ message: 'Escolha de 1 a 5 estrelas' })
  @Min(1, { message: 'Escolha de 1 a 5 estrelas' })
  @Max(5, { message: 'Escolha de 1 a 5 estrelas' })
  rating: number

  @IsOptional()
  @IsString()
  @MaxLength(REVIEW_COMMENT_MAX, { message: `Use até ${REVIEW_COMMENT_MAX} caracteres` })
  comment?: string | null
}

export class ListReviewsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(Object.values(ReviewStatus))
  status?: ReviewStatus
}

export class ModerateReviewDto {
  @IsIn([ReviewStatus.APROVADA, ReviewStatus.RECUSADA])
  status: ReviewStatus.APROVADA | ReviewStatus.RECUSADA
}

/** A cliente avalia o pedido entregue (área "meus pedidos"). */
@ApiTags('Área da cliente')
@ApiBearerAuth()
@UseGuards(CustomerAuthGuard)
@Controller('customer/orders')
export class CustomerReviewsController {
  constructor(private readonly submit: SubmitReviewUseCase) {}

  @Post(':number/review')
  @HttpCode(201)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async create(
    @CurrentCustomer() { cpf }: CustomerSession,
    @Param('number', ParseIntPipe) orderNumber: number,
    @Body() dto: SubmitReviewDto,
  ) {
    const review = await this.submit.execute({ cpf, orderNumber, rating: dto.rating, comment: dto.comment })
    return { rating: review.rating, comment: review.comment, status: review.status }
  }
}

function presentAdminReview(r: AdminReviewRow) {
  return {
    ...r,
    moderatedAt: r.moderatedAt ? isoDate(new Date(r.moderatedAt)) : null,
    createdAt: isoDate(new Date(r.createdAt)),
  }
}

/** Moderação no dashboard: só o que for aprovado aparece no anúncio. */
@ApiTags('Admin · Avaliações')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(
    private readonly listReviews: ListAdminReviewsUseCase,
    private readonly moderate: ModerateReviewUseCase,
  ) {}

  @Get()
  async list(@Query() { page, pageSize, status }: ListReviewsQueryDto) {
    const { counts, ...result } = await this.listReviews.execute({ filters: { status }, page: { page, pageSize } })
    return { ...presentPaginated(result, presentAdminReview), counts }
  }

  @Patch(':id')
  @HttpCode(204)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() { status }: ModerateReviewDto) {
    await this.moderate.execute({ id, decision: status })
  }
}

/** Avaliações aprovadas no anúncio do produto (público). */
@ApiTags('Catálogo')
@Controller('catalog/products')
export class ProductReviewsController {
  constructor(private readonly getReviews: GetProductReviewsUseCase) {}

  @Get(':slug/reviews')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  async list(@Param('slug') slug: string) {
    const { average, count, reviews } = await this.getReviews.execute(slug)
    return { average, count, reviews: reviews.map((r) => ({ ...r, createdAt: isoDate(new Date(r.createdAt)) })) }
  }
}
