import { Body, Controller, Get, Header, HttpCode, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { IsEmail, IsString, MaxLength } from 'class-validator'
import { toReais } from '../../../../shared/domain/money'
import { isoDate } from '../../../../shared/presentation/http/format'
import type { CustomerOrderView } from '../../application/customer-orders.query'
import { CustomerLoginUseCase, ListCustomerOrdersUseCase } from '../../application/customer-orders.use-cases'
import type { CustomerSession } from '../../domain/customer-session'
import { CurrentCustomer, CustomerAuthGuard } from './customer-auth.guard'

export class CustomerLoginDto {
  /** CPF usado na compra (com ou sem pontuação) */
  @IsString()
  @MaxLength(20)
  cpf: string

  /** E-mail usado na mesma compra */
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string
}

export function presentCustomerOrder(o: CustomerOrderView) {
  return {
    number: o.number,
    status: o.status,
    stage: o.stage,
    total: toReais(o.totalCents),
    items: o.items,
    shipping: o.shipping,
    tracking: o.tracking,
    invoice: o.invoice,
    giftWrap: o.giftWrap,
    address: o.address,
    review: o.review ? { ...o.review, createdAt: isoDate(o.review.createdAt) } : null,
    deliveredAt: o.deliveredAt ? isoDate(new Date(o.deliveredAt)) : null,
    createdAt: isoDate(new Date(o.createdAt)),
  }
}

/**
 * Área da cliente sem cadastro: login com CPF + e-mail da compra, depois token Bearer.
 * Limite baixo de tentativas no login para dificultar varredura de CPFs.
 */
@ApiTags('Área da cliente')
@Controller('customer')
export class CustomerOrdersController {
  constructor(
    private readonly login: CustomerLoginUseCase,
    private readonly listOrders: ListCustomerOrdersUseCase,
  ) {}

  @Post('auth/login')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  async signIn(@Body() dto: CustomerLoginDto) {
    const { token, expiresAt, firstName } = await this.login.execute(dto)
    return { accessToken: token, expiresAt: isoDate(expiresAt), firstName }
  }

  @Get('orders')
  @ApiBearerAuth()
  @UseGuards(CustomerAuthGuard)
  @Header('Cache-Control', 'no-store')
  async orders(@CurrentCustomer() { cpf }: CustomerSession) {
    const { firstName, orders } = await this.listOrders.execute(cpf)
    return { firstName, orders: orders.map(presentCustomerOrder) }
  }
}
