import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import type { Env } from '../../../config/env'
import { UnauthorizedError } from '../../../shared/domain/domain-error'
import { CustomerTokenService, type CustomerSession, type IssuedCustomerToken } from '../domain/customer-session'

const AUDIENCE = 'liriou:cliente'
/** A cliente consulta poucas vezes por pedido: 30 dias evita pedir login a cada visita */
const EXPIRES_IN = '30d'

/**
 * JWT da cliente. A chave é derivada do JWT_SECRET, mas é OUTRA chave: um token de cliente
 * nunca passa na verificação do admin (e vice-versa).
 */
@Injectable()
export class JwtCustomerTokenService extends CustomerTokenService {
  private readonly secret: string

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<Env, true>,
  ) {
    super()
    this.secret = createHash('sha256').update(`customer-session:${config.get('JWT_SECRET')}`).digest('hex')
  }

  async issue({ cpf }: CustomerSession): Promise<IssuedCustomerToken> {
    const token = await this.jwt.signAsync({ sub: cpf }, { secret: this.secret, audience: AUDIENCE, expiresIn: EXPIRES_IN })
    const { exp } = this.jwt.decode<{ exp: number }>(token)
    return { token, expiresAt: new Date(exp * 1000) }
  }

  async verify(token: string): Promise<CustomerSession> {
    try {
      const { sub } = await this.jwt.verifyAsync<{ sub: string }>(token, { secret: this.secret, audience: AUDIENCE })
      if (!/^\d{11}$/.test(sub)) throw new Error('sub inválido')
      return { cpf: sub }
    } catch {
      throw new UnauthorizedError('Sessão expirada. Entre de novo para ver seus pedidos.', 'INVALID_CUSTOMER_TOKEN')
    }
  }
}
