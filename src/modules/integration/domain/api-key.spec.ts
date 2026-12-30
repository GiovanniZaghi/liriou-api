import type { ExecutionContext } from '@nestjs/common'
import { InvalidApiKeyError } from './errors'
import { ApiKey, API_KEY_PREFIX, hashApiKey, looksLikeApiKey } from './api-key'
import type { ApiKeyRepository } from './ports'
import { IntegrationKeyGuard } from '../presentation/http/integration-key.guard'

describe('ApiKey', () => {
  it('gera lir_live_ + 32 bytes base64url; guarda só o hash e um prefixo visível', () => {
    const { key, secret } = ApiKey.generate('Synk')
    expect(secret).toMatch(/^lir_live_[A-Za-z0-9_-]{43}$/)
    expect(looksLikeApiKey(secret)).toBe(true)
    expect(key.prefix).toBe(secret.slice(0, API_KEY_PREFIX.length + 4))
    expect(key.keyHash).toBe(hashApiKey(secret))
    expect(JSON.stringify(key.toSnapshot())).not.toContain(secret)
  })

  it('cada chave é única', () => {
    const a = ApiKey.generate('Synk').secret
    const b = ApiKey.generate('Synk').secret
    expect(a).not.toBe(b)
  })

  it('chave revogada deixa de valer', () => {
    const { key, secret } = ApiKey.generate('Synk')
    expect(key.matches(secret)).toBe(true)
    expect(key.revoke()).toBe(true)
    expect(key.revoke()).toBe(false)
    expect(key.matches(secret)).toBe(false)
  })
})

describe('IntegrationKeyGuard', () => {
  function setup() {
    const { key, secret } = ApiKey.generate('Synk')
    const touched: string[] = []
    const repo = {
      findByHash: async (hash: string) => (hash === key.keyHash ? key : null),
      touchLastUsed: async (id: string) => void touched.push(id),
    } as unknown as ApiKeyRepository
    const guard = new IntegrationKeyGuard(repo)
    const request = (authorization?: string) => {
      const req: Record<string, unknown> = { headers: authorization ? { authorization } : {} }
      const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext
      return { req, ctx }
    }
    return { key, secret, guard, request, touched }
  }

  it('aceita a chave válida, identifica o cliente e registra o último uso', async () => {
    const { key, secret, guard, request, touched } = setup()
    const { req, ctx } = request(`Bearer ${secret}`)
    await expect(guard.canActivate(ctx)).resolves.toBe(true)
    expect(req.integrationClient).toEqual({ keyId: key.id, name: 'Synk' })
    expect(touched).toEqual([key.id])
  })

  it.each([
    ['sem cabeçalho', undefined],
    ['outro esquema', 'Basic abc'],
    ['formato errado', 'Bearer abc'],
    ['chave desconhecida', `Bearer ${ApiKey.generate('Outra').secret}`],
  ])('recusa com 401: %s', async (_label, header) => {
    const { guard, request } = setup()
    await expect(guard.canActivate(request(header).ctx)).rejects.toBeInstanceOf(InvalidApiKeyError)
  })

  it('recusa chave revogada', async () => {
    const { key, secret, guard, request } = setup()
    key.revoke()
    await expect(guard.canActivate(request(`Bearer ${secret}`).ctx)).rejects.toBeInstanceOf(InvalidApiKeyError)
  })
})
