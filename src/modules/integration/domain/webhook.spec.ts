import { createHmac } from 'node:crypto'
import { signWebhook, verifyWebhookSignature } from './webhook-signature'
import { DeliveryStatus, MAX_ATTEMPTS, RETRY_DELAYS_MS, WebhookDelivery } from './webhook-delivery'

describe('Assinatura do webhook', () => {
  const secret = 'segredo-do-synk-1234'
  const body = '{"id":"e1","event":"order.paid","createdAt":"2026-12-29T12:00:00.000Z","data":{}}'
  const ts = 1798545600

  it('é o HMAC-SHA256 hex de "<timestamp>.<corpo cru>", com prefixo sha256=', () => {
    const expected = createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')
    expect(signWebhook(secret, ts, body)).toBe(`sha256=${expected}`)
  })

  it('verifica a assinatura correta dentro da janela de 5 minutos', () => {
    const signature = signWebhook(secret, ts, body)
    expect(verifyWebhookSignature({ secret, timestamp: ts, rawBody: body, signature, now: new Date((ts + 60) * 1000) })).toBe(true)
  })

  it('recusa corpo alterado, segredo errado ou timestamp velho (replay)', () => {
    const signature = signWebhook(secret, ts, body)
    const now = new Date(ts * 1000)
    expect(verifyWebhookSignature({ secret, timestamp: ts, rawBody: body + ' ', signature, now })).toBe(false)
    expect(verifyWebhookSignature({ secret: 'outro-segredo-qualquer', timestamp: ts, rawBody: body, signature, now })).toBe(false)
    expect(verifyWebhookSignature({ secret, timestamp: ts, rawBody: body, signature, now: new Date((ts + 600) * 1000) })).toBe(false)
  })
})

describe('Tentativas de entrega', () => {
  it('espera 1 min, 5 min, 30 min, 2 h, 6 h e 24 h; depois fica como falho', () => {
    const d = WebhookDelivery.enqueue('order.paid', 'o1')
    let now = new Date('2026-12-29T12:00:00Z')
    const waits: number[] = []
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      d.recordAttempt({ statusCode: 500, error: null }, now)
      if (d.nextAttemptAt) {
        waits.push(d.nextAttemptAt.getTime() - now.getTime())
        now = d.nextAttemptAt
      }
    }
    expect(waits).toEqual([...RETRY_DELAYS_MS])
    expect(d.status).toBe(DeliveryStatus.FAILED)
    expect(d.attempts).toBe(7)
    expect(d.lastError).toBe('HTTP 500')
  })

  it('só 2xx conta como entregue (redirecionamento e timeout não)', () => {
    const d = WebhookDelivery.enqueue('ping', null)
    d.recordAttempt({ statusCode: 302, error: null })
    expect(d.status).toBe(DeliveryStatus.PENDING)
    d.recordAttempt({ statusCode: null, error: 'Sem resposta em 10 s' })
    expect(d.lastError).toBe('Sem resposta em 10 s')
    d.recordAttempt({ statusCode: 204, error: null })
    expect(d.status).toBe(DeliveryStatus.DELIVERED)
    expect(d.deliveredAt).toBeInstanceOf(Date)
  })

  it('o corpo é congelado na 1ª tentativa e "reenviar" mantém id e corpo', () => {
    const d = WebhookDelivery.enqueue('order.paid', 'o1')
    d.freezeBody('{"a":1}')
    d.freezeBody('{"a":2}')
    for (let i = 0; i < MAX_ATTEMPTS; i++) d.recordAttempt({ statusCode: 500, error: null })
    const id = d.id
    d.resend()
    expect(d.status).toBe(DeliveryStatus.PENDING)
    expect(d.attempts).toBe(0)
    expect(d.id).toBe(id)
    expect(d.body).toBe('{"a":1}')
  })
})
