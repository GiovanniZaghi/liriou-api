import { Injectable } from '@nestjs/common'
import { IntegrationEvents, subjectKindOf, type IntegrationEventType } from '../../../shared/application/integration-events'
import { StockManagement } from '../../../shared/application/stock-management'
import { IntegrationSettingsRepository, WebhookDeliveryRepository } from '../domain/ports'
import { WebhookDelivery } from '../domain/webhook-delivery'

/**
 * Fila de saída (outbox). Grava na transação em andamento: se a mudança for desfeita, o evento some junto.
 * O corpo é montado na hora do envio (com o estado completo do pedido/produto) e congelado na 1ª tentativa.
 */
@Injectable()
export class OutboxIntegrationEvents extends IntegrationEvents {
  constructor(
    private readonly settings: IntegrationSettingsRepository,
    private readonly deliveries: WebhookDeliveryRepository,
  ) {
    super()
  }

  async publish(type: IntegrationEventType, subjectId: string) {
    const { webhookUrl } = await this.settings.get()
    if (!webhookUrl) return
    const subject = subjectKindOf(type) === 'none' ? null : subjectId
    // Mesmo evento do mesmo assunto ainda não enviado: o corpo sai com o estado mais recente de qualquer jeito
    if (await this.deliveries.hasUnsent(type, subject)) return
    await this.deliveries.insert(WebhookDelivery.enqueue(type, subject))
  }
}

@Injectable()
export class SettingsStockManagement extends StockManagement {
  constructor(private readonly settings: IntegrationSettingsRepository) {
    super()
  }

  async isExternal() {
    return (await this.settings.get()).stockManagedExternally
  }
}
