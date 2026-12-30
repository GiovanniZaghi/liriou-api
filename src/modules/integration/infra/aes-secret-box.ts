import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Env } from '../../../config/env'
import { SecretBox } from '../domain/ports'

const VERSION = 'v1'

/**
 * AES-256-GCM com a chave INTEGRATION_ENCRYPTION_KEY (32 bytes em base64).
 * Formato guardado: "v1.<iv>.<tag>.<cifrado>" (base64url). O GCM detecta qualquer adulteração.
 */
@Injectable()
export class AesSecretBox extends SecretBox {
  private readonly key: Buffer | null

  constructor(config: ConfigService<Env, true>) {
    super()
    const raw = config.get('INTEGRATION_ENCRYPTION_KEY', { infer: true })
    this.key = raw ? AesSecretBox.parseKey(raw) : null
  }

  static parseKey(raw: string): Buffer {
    const key = Buffer.from(raw.trim(), 'base64')
    if (key.length !== 32) throw new Error('INTEGRATION_ENCRYPTION_KEY precisa ter 32 bytes em base64 (openssl rand -base64 32)')
    return key
  }

  get isConfigured() {
    return this.key !== null
  }

  encrypt(plain: string): string {
    const key = this.requireKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    return [VERSION, iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.')
  }

  decrypt(sealed: string): string {
    const key = this.requireKey()
    const [version, iv, tag, data] = sealed.split('.')
    if (version !== VERSION || !iv || !tag || data === undefined) throw new Error('Segredo em formato inválido')
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
  }

  private requireKey() {
    if (!this.key) throw new Error('INTEGRATION_ENCRYPTION_KEY não configurada')
    return this.key
  }
}
