/**
 * Sessão da área da cliente (sem cadastro/senha): o "login" é o CPF + o e-mail usados na compra.
 * O token só carrega o CPF; é separado do token do admin (outra chave e outra audiência).
 */
export interface CustomerSession {
  /** 11 dígitos */
  cpf: string
}

export interface IssuedCustomerToken {
  token: string
  expiresAt: Date
}

export abstract class CustomerTokenService {
  abstract issue(session: CustomerSession): Promise<IssuedCustomerToken>
  /** Lança UnauthorizedError se o token for inválido, expirado ou de outra audiência */
  abstract verify(token: string): Promise<CustomerSession>
}
