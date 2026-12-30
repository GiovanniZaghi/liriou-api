import { Injectable, Logger } from '@nestjs/common'
import { subjectKindOf } from '../../../shared/application/integration-events'
import { IntegrationSettingsRepository, SecretBox, WebhookDeliveryRepository, WebhookSender } from '../domain/ports'
import { signWebhook } from '../domain/webhook-signature'
import { DeliveryStatus, type WebhookDelivery } from '../domain/webhook-delivery'
import { IntegrationReadModel } from './read-model'

export const WEBHOOK_TIMEOUT_MS = 10_000
const BATCH = 20

export interface DeliveryOutcome {
  delivered: boolean
  statusCode: number | null
  error: string | null
  attempts: number
  status: DeliveryStatus
}

/** Envia os eventos da fila: monta o corpo (1ª tentativa), assina e registra o resultado. */
@Injectable()
export class WebhookDispatcher {
  private readonly logger = new Logger(WebhookDispatcher.name)

  constructor(
    private readonly deliveries: WebhookDeliveryRepository,
    private readonly settings: IntegrationSettingsRepository,
    private readonly secrets: SecretBox,
    private readonly sender: WebhookSender,
    private readonly read: IntegrationReadModel,
  ) {}

  /** Envia o que venceu. Retorna quantos eventos foram tentados. */
  async dispatchDue(now = new Date()): Promise<number> {
    const due = await this.deliveries.claimDue(BATCH, now)
    for (const delivery of due) await this.deliver(delivery)
    return due.length
  }

  async deliver(delivery: WebhookDelivery): Promise<DeliveryOutcome> {
    const { webhookUrl, webhookSecretEncrypted } = await this.settings.get()
    if (!webhookUrl || !webhookSecretEncrypted || !this.secrets.isConfigured) {
      delivery.failWithoutTarget()
      await this.deliveries.save(delivery)
      return this.outcome(delivery)
    }

    delivery.freezeBody(await this.buildBody(delivery))
    const timestamp = Math.floor(Date.now() / 1000)
    const result = await this.sender.send({
      url: webhookUrl,
      body: delivery.body!,
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      headers: {
        'X-Liriou-Event': delivery.event,
        'X-Liriou-Delivery': delivery.id,
        'X-Liriou-Timestamp': String(timestamp),
        'X-Liriou-Signature': signWebhook(this.secrets.decrypt(webhookSecretEncrypted), timestamp, delivery.body!),
      },
    })
    delivery.recordAttempt(result)
    await this.deliveries.save(delivery)
    if (delivery.status === DeliveryStatus.FAILED) {
      this.logger.warn(`Webhook ${delivery.event} ${delivery.id} falhou de vez após ${delivery.attempts} tentativas: ${delivery.lastError}`)
    }
    return this.outcome(delivery)
  }

  /** Corpo: { id, event, createdAt, data } com o objeto completo no formato da API */
  private async buildBody(delivery: WebhookDelivery): Promise<string> {
    const kind = subjectKindOf(delivery.event)
    const data =
      kind === 'order' ? await this.read.orderById(delivery.subjectId!)
      : kind === 'product' ? await this.read.productById(delivery.subjectId!)
      : { message: 'pong' }
    return JSON.stringify({ id: delivery.id, event: delivery.event, createdAt: delivery.createdAt.toISOString(), data })
  }

  private outcome(d: WebhookDelivery): DeliveryOutcome {
    return {
      delivered: d.status === DeliveryStatus.DELIVERED,
      statusCode: d.lastStatusCode,
      error: d.lastError,
      attempts: d.attempts,
      status: d.status,
    }
  }
}
