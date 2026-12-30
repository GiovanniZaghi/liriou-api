import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Assinatura dos webhooks: HMAC-SHA256 de "<timestamp>.<corpo cru>" com o segredo cadastrado pelo ERP.
 * Cabeçalho: `X-Liriou-Signature: sha256=<hex>`.
 */
export function signWebhook(secret: string, timestamp: number, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')}`
}

/**
 * Verificação do lado de quem recebe (mesmo algoritmo do contrato). Recusa timestamps fora da janela
 * para evitar replay.
 */
export function verifyWebhookSignature(input: {
  secret: string
  timestamp: string | number
  rawBody: string
  signature: string
  toleranceSeconds?: number
  now?: Date
}): boolean {
  const ts = Number(input.timestamp)
  if (!Number.isInteger(ts)) return false
  const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (Math.abs(nowSec - ts) > (input.toleranceSeconds ?? 300)) return false
  const expected = Buffer.from(signWebhook(input.secret, ts, input.rawBody))
  const received = Buffer.from(input.signature)
  return expected.length === received.length && timingSafeEqual(expected, received)
}
