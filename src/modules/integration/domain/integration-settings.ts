import { ValidationError } from '../../../shared/domain/domain-error'

/** Configuração da integração (uma por loja) */
export interface IntegrationSettings {
  /** true = o ERP manda no saldo físico; painel fica só leitura */
  stockManagedExternally: boolean
  webhookUrl: string | null
  /** Segredo do HMAC, criptografado (AES-256-GCM) */
  webhookSecretEncrypted: string | null
  webhookUpdatedAt: Date | null
}

export const DEFAULT_SETTINGS: IntegrationSettings = {
  stockManagedExternally: false,
  webhookUrl: null,
  webhookSecretEncrypted: null,
  webhookUpdatedAt: null,
}

export const WEBHOOK_SECRET_MIN = 16
export const WEBHOOK_SECRET_MAX = 256

/** URL do webhook: https (http só fora de produção, para testes locais) */
export function parseWebhookTarget(url: string, secret: string, allowInsecure: boolean) {
  const errors: Record<string, string> = {}
  let parsed: URL | null = null
  try {
    parsed = new URL(url.trim())
  } catch {
    errors.url = 'Informe uma URL válida'
  }
  if (parsed && parsed.protocol !== 'https:' && !(allowInsecure && parsed.protocol === 'http:')) {
    errors.url = 'A URL do webhook precisa ser https'
  }
  if (parsed && (parsed.username || parsed.password)) errors.url = 'Não coloque usuário/senha na URL'
  if (secret.length < WEBHOOK_SECRET_MIN || secret.length > WEBHOOK_SECRET_MAX) {
    errors.secret = `O segredo precisa ter de ${WEBHOOK_SECRET_MIN} a ${WEBHOOK_SECRET_MAX} caracteres`
  }
  if (Object.keys(errors).length) throw new ValidationError(errors)
  return { url: parsed!.toString(), secret }
}
