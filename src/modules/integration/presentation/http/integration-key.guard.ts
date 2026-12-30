import { createParamDecorator, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'
import { hashApiKey, looksLikeApiKey } from '../../domain/api-key'
import { InvalidApiKeyError } from '../../domain/errors'
import { ApiKeyRepository } from '../../domain/ports'

export interface IntegrationClient {
  keyId: string
  name: string
}

type IntegrationRequest = Request & { integrationClient?: IntegrationClient }

/**
 * Autenticação da API de integração: `Authorization: Bearer lir_live_...`, separada do login do admin.
 * Chave inválida, revogada ou ausente = 401. A chave nunca vai para log.
 */
@Injectable()
export class IntegrationKeyGuard implements CanActivate {
  constructor(private readonly keys: ApiKeyRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<IntegrationRequest>()
    const header = req.headers.authorization ?? ''
    const [scheme, token] = header.split(' ')
    if (scheme !== 'Bearer' || !token || !looksLikeApiKey(token)) throw new InvalidApiKeyError()

    const key = await this.keys.findByHash(hashApiKey(token))
    if (!key || !key.matches(token)) throw new InvalidApiKeyError()

    await this.keys.touchLastUsed(key.id, new Date())
    req.integrationClient = { keyId: key.id, name: key.name }
    return true
  }
}

export const CurrentIntegrationClient = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<IntegrationRequest>().integrationClient!,
)
