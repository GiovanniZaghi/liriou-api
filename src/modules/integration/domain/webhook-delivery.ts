import { randomUUID } from 'node:crypto'
import type { IntegrationEventType } from '../../../shared/application/integration-events'

const MINUTE = 60_000
/** Espera antes de cada nova tentativa (depois da 1ª falha, da 2ª...). Depois da última, o evento fica como falho. */
export const RETRY_DELAYS_MS = [1 * MINUTE, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE, 360 * MINUTE, 1440 * MINUTE] as const
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1

export enum DeliveryStatus {
  PENDING = 'pending',
  DELIVERED = 'delivered',
  FAILED = 'failed',
}

export interface WebhookDeliveryProps {
  /** Id do evento: o mesmo em todas as tentativas (X-Liriou-Delivery) */
  id: string
  event: IntegrationEventType
  /** Pedido ou produto do evento (null no ping) */
  subjectId: string | null
  /** Corpo exato enviado. Montado na 1ª tentativa e reaproveitado nas seguintes. */
  body: string | null
  status: DeliveryStatus
  attempts: number
  nextAttemptAt: Date | null
  lastAttemptAt: Date | null
  lastStatusCode: number | null
  lastError: string | null
  deliveredAt: Date | null
  createdAt: Date
}

/** Um evento na fila de saída e o histórico das tentativas de entrega. */
export class WebhookDelivery {
  private constructor(private props: WebhookDeliveryProps) {}

  static enqueue(event: IntegrationEventType, subjectId: string | null, now = new Date()): WebhookDelivery {
    return new WebhookDelivery({
      id: randomUUID(),
      event,
      subjectId,
      body: null,
      status: DeliveryStatus.PENDING,
      attempts: 0,
      nextAttemptAt: now,
      lastAttemptAt: null,
      lastStatusCode: null,
      lastError: null,
      deliveredAt: null,
      createdAt: now,
    })
  }

  static restore(props: WebhookDeliveryProps): WebhookDelivery {
    return new WebhookDelivery(props)
  }

  /** Congela o corpo na 1ª tentativa: as próximas mandam exatamente o mesmo conteúdo */
  freezeBody(body: string) {
    if (this.props.body === null) this.props.body = body
  }

  /** Só resposta 2xx conta como entregue */
  recordAttempt(result: { statusCode: number | null; error: string | null }, now = new Date()) {
    this.props.attempts += 1
    this.props.lastAttemptAt = now
    this.props.lastStatusCode = result.statusCode
    const ok = result.statusCode !== null && result.statusCode >= 200 && result.statusCode < 300
    if (ok) {
      this.props.status = DeliveryStatus.DELIVERED
      this.props.deliveredAt = now
      this.props.nextAttemptAt = null
      this.props.lastError = null
      return
    }
    this.props.lastError = (result.error ?? `HTTP ${result.statusCode}`).slice(0, 300)
    const delay = RETRY_DELAYS_MS[this.props.attempts - 1]
    if (delay === undefined) {
      this.props.status = DeliveryStatus.FAILED
      this.props.nextAttemptAt = null
    } else {
      this.props.nextAttemptAt = new Date(now.getTime() + delay)
    }
  }

  /** Sem webhook cadastrado não há para onde mandar: falha sem gastar as tentativas */
  failWithoutTarget(now = new Date()) {
    this.props.status = DeliveryStatus.FAILED
    this.props.lastError = 'Nenhum webhook cadastrado'
    this.props.lastAttemptAt = now
    this.props.nextAttemptAt = null
  }

  /** Desiste das próximas tentativas (ex.: ping de teste) */
  stopRetrying() {
    if (this.props.status !== DeliveryStatus.PENDING) return
    this.props.status = DeliveryStatus.FAILED
    this.props.nextAttemptAt = null
  }

  /** Botão "reenviar" do painel: volta para a fila, com as tentativas zeradas (mesmo id e mesmo corpo) */
  resend(now = new Date()) {
    this.props.status = DeliveryStatus.PENDING
    this.props.attempts = 0
    this.props.nextAttemptAt = now
    this.props.lastError = null
  }

  get id() { return this.props.id }
  get event() { return this.props.event }
  get subjectId() { return this.props.subjectId }
  get body() { return this.props.body }
  get status() { return this.props.status }
  get attempts() { return this.props.attempts }
  get nextAttemptAt() { return this.props.nextAttemptAt }
  get lastAttemptAt() { return this.props.lastAttemptAt }
  get lastStatusCode() { return this.props.lastStatusCode }
  get lastError() { return this.props.lastError }
  get deliveredAt() { return this.props.deliveredAt }
  get createdAt() { return this.props.createdAt }

  toSnapshot(): Readonly<WebhookDeliveryProps> {
    return { ...this.props }
  }
}
