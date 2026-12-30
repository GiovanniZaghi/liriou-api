import { Injectable } from '@nestjs/common'
import { ApiKey } from '../domain/api-key'
import { ApiKeyNotFoundError, DeliveryNotFoundError } from '../domain/errors'
import { ApiKeyRepository, IntegrationSettingsRepository, SecretBox, WebhookDeliveryRepository } from '../domain/ports'
import { DeliveryStatus } from '../domain/webhook-delivery'

/** Chaves de integração no painel. A chave em texto só sai na resposta de `generate`. */
@Injectable()
export class ApiKeysUseCases {
  constructor(private readonly keys: ApiKeyRepository) {}

  list() {
    return this.keys.list()
  }

  async generate(name: string) {
    const { key, secret } = ApiKey.generate(name)
    await this.keys.save(key)
    return { key, secret }
  }

  async revoke(id: string) {
    const key = await this.keys.findById(id)
    if (!key) throw new ApiKeyNotFoundError()
    if (key.revoke()) await this.keys.save(key)
    return key
  }
}

/** Situação da integração: estoque externo, webhook cadastrado e a fila de eventos */
@Injectable()
export class IntegrationStatusUseCases {
  constructor(
    private readonly settings: IntegrationSettingsRepository,
    private readonly deliveries: WebhookDeliveryRepository,
    private readonly secrets: SecretBox,
  ) {}

  async status(filter?: DeliveryStatus) {
    const [settings, counts, recent] = await Promise.all([
      this.settings.get(),
      this.deliveries.countByStatus(),
      this.deliveries.recent(50, filter),
    ])
    return {
      stockManagedExternally: settings.stockManagedExternally,
      encryptionConfigured: this.secrets.isConfigured,
      webhook: settings.webhookUrl ? { url: settings.webhookUrl, updatedAt: settings.webhookUpdatedAt } : null,
      counts,
      recent,
    }
  }

  /** Botão "reenviar": volta para a fila com as tentativas zeradas (mesmo id e mesmo corpo) */
  async resend(id: string) {
    const delivery = await this.deliveries.findById(id)
    if (!delivery) throw new DeliveryNotFoundError()
    delivery.resend()
    await this.deliveries.save(delivery)
    return delivery
  }
}
