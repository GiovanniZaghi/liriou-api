import { Injectable } from '@nestjs/common'
import { UnauthorizedError, ValidationError } from '../../../shared/domain/domain-error'
import type { UseCase } from '../../../shared/application/use-case'
import { isValidCpf } from '../../cart/domain/checkout-data'
import { CustomerTokenService, type IssuedCustomerToken } from '../domain/customer-session'
import { CustomerOrdersQuery, type CustomerOrdersResult } from './customer-orders.query'

export interface CustomerLoginInput {
  cpf: string
  email: string
}

/**
 * Login simples da cliente, sem cadastro nem senha: CPF + e-mail usados na mesma compra.
 * Mensagem genérica no erro para não revelar se o CPF tem pedidos.
 */
@Injectable()
export class CustomerLoginUseCase implements UseCase<CustomerLoginInput, IssuedCustomerToken & { firstName: string }> {
  constructor(
    private readonly orders: CustomerOrdersQuery,
    private readonly tokens: CustomerTokenService,
  ) {}

  async execute({ cpf: cpfInput, email: emailInput }: CustomerLoginInput) {
    const cpf = cpfInput.replace(/\D/g, '')
    const email = emailInput.trim().toLowerCase()
    if (!isValidCpf(cpf)) throw new ValidationError({ cpf: 'CPF inválido' })

    const match = await this.orders.matchCredentials(cpf, email)
    if (!match) {
      throw new UnauthorizedError(
        'Não encontramos pedidos com este CPF e e-mail. Use os mesmos dados informados na compra.',
        'CUSTOMER_NOT_FOUND',
      )
    }
    return { ...(await this.tokens.issue({ cpf })), firstName: match.firstName }
  }
}

/** "Meus pedidos" da cliente logada. */
@Injectable()
export class ListCustomerOrdersUseCase implements UseCase<string, CustomerOrdersResult> {
  constructor(private readonly orders: CustomerOrdersQuery) {}

  execute(cpf: string) {
    return this.orders.byCpf(cpf)
  }
}
