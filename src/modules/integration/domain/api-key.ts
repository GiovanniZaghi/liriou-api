import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { ValidationError } from '../../../shared/domain/domain-error'

export const API_KEY_PREFIX = 'lir_live_'
/** Caracteres da chave mostrados no painel para reconhecê-la (ex.: lir_live_ab12) */
const VISIBLE_CHARS = 4

/** O que uma chave pode fazer. Hoje toda chave nasce com acesso total ("*"). */
export const INTEGRATION_PERMISSIONS = ['*'] as const

export interface ApiKeyProps {
  id: string
  name: string
  /** Início da chave, para reconhecer no painel (nunca a chave inteira) */
  prefix: string
  /** SHA-256 da chave em hex: o banco nunca guarda a chave */
  keyHash: string
  permissions: string[]
  lastUsedAt: Date | null
  revokedAt: Date | null
  createdAt: Date
}

export function hashApiKey(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

/** Chave de integração do ERP. A chave em texto só existe no momento em que é gerada. */
export class ApiKey {
  private constructor(private props: ApiKeyProps) {}

  /** Gera uma chave nova. `secret` deve ser mostrado uma única vez e descartado. */
  static generate(name: string, now = new Date()): { key: ApiKey; secret: string } {
    const clean = name.trim()
    if (clean.length < 2 || clean.length > 80) throw new ValidationError({ name: 'Dê um nome de 2 a 80 caracteres (ex.: "Synk")' })
    const secret = API_KEY_PREFIX + randomBytes(32).toString('base64url')
    const key = new ApiKey({
      id: randomUUID(),
      name: clean,
      prefix: secret.slice(0, API_KEY_PREFIX.length + VISIBLE_CHARS),
      keyHash: hashApiKey(secret),
      permissions: [...INTEGRATION_PERMISSIONS],
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
    })
    return { key, secret }
  }

  static restore(props: ApiKeyProps): ApiKey {
    return new ApiKey(props)
  }

  /** A chave apresentada bate com esta (comparação em tempo constante) e ainda vale? */
  matches(secret: string): boolean {
    if (this.isRevoked) return false
    const a = Buffer.from(hashApiKey(secret), 'hex')
    const b = Buffer.from(this.props.keyHash, 'hex')
    return a.length === b.length && timingSafeEqual(a, b)
  }

  revoke(now = new Date()): boolean {
    if (this.props.revokedAt) return false
    this.props.revokedAt = now
    return true
  }

  get id() { return this.props.id }
  get name() { return this.props.name }
  get prefix() { return this.props.prefix }
  get keyHash() { return this.props.keyHash }
  get permissions() { return [...this.props.permissions] }
  get lastUsedAt() { return this.props.lastUsedAt }
  get revokedAt() { return this.props.revokedAt }
  get createdAt() { return this.props.createdAt }
  get isRevoked() { return this.props.revokedAt !== null }

  toSnapshot(): Readonly<ApiKeyProps> {
    return { ...this.props, permissions: [...this.props.permissions] }
  }
}

/** Formato da chave, para recusar rápido o que nem parece uma chave */
export function looksLikeApiKey(value: string): boolean {
  return value.startsWith(API_KEY_PREFIX) && /^[A-Za-z0-9_-]{43}$/.test(value.slice(API_KEY_PREFIX.length))
}
