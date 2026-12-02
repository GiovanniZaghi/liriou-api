import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common'
import type { Request } from 'express'
import { UnauthorizedError } from '../../../../shared/domain/domain-error'
import { CustomerTokenService, type CustomerSession } from '../../domain/customer-session'

type CustomerRequest = Request & { customer?: CustomerSession }

/** Exige `Authorization: Bearer <token da cliente>` (emitido em POST /customer/auth/login). */
@Injectable()
export class CustomerAuthGuard implements CanActivate {
  constructor(private readonly tokens: CustomerTokenService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<CustomerRequest>()
    const [scheme, token] = (request.headers.authorization ?? '').split(' ')
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedError()
    request.customer = await this.tokens.verify(token)
    return true
  }
}

/** Cliente autenticada pelo CustomerAuthGuard. */
export const CurrentCustomer = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): CustomerSession => ctx.switchToHttp().getRequest<CustomerRequest>().customer!,
)
