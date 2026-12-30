import { Global, Module } from '@nestjs/common'
import { IntegrationEvents } from '../../shared/application/integration-events'
import { StockManagement } from '../../shared/application/stock-management'
import { OutboxIntegrationEvents, SettingsStockManagement } from './application/outbox'
import { IntegrationSettingsRepository, WebhookDeliveryRepository } from './domain/ports'
import { SqlIntegrationSettingsRepository, SqlWebhookDeliveryRepository } from './infra/sql-integration.repositories'

/**
 * O que os outros módulos precisam da integração, sem depender dela: publicar eventos (pedido, produto,
 * estoque) e saber se o estoque é do ERP. Global para produtos/pedidos não importarem o módulo de integração.
 */
@Global()
@Module({
  providers: [
    { provide: IntegrationSettingsRepository, useClass: SqlIntegrationSettingsRepository },
    { provide: WebhookDeliveryRepository, useClass: SqlWebhookDeliveryRepository },
    { provide: IntegrationEvents, useClass: OutboxIntegrationEvents },
    { provide: StockManagement, useClass: SettingsStockManagement },
  ],
  exports: [IntegrationEvents, StockManagement, IntegrationSettingsRepository, WebhookDeliveryRepository],
})
export class IntegrationCoreModule {}
