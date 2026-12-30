import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { OrdersModule } from '../orders/orders.module'
import { ProductsModule } from '../products/products.module'
import { ApiKeysUseCases, IntegrationStatusUseCases } from './application/admin-integration.use-cases'
import {
  GetStoreInfoUseCase,
  IntegrationCatalogUseCases,
  IntegrationOrdersUseCases,
  IntegrationSettingsUseCases,
  SyncStockUseCase,
} from './application/integration.use-cases'
import { IntegrationReadModel } from './application/read-model'
import { WebhookDispatcher } from './application/webhook-dispatcher'
import { FulfillmentRepository } from './domain/fulfillment'
import { ApiKeyRepository, IdempotencyStore, SecretBox, WebhookSender } from './domain/ports'
import { AesSecretBox } from './infra/aes-secret-box'
import { FetchWebhookSender } from './infra/fetch-webhook-sender'
import { IntegrationScheduler } from './infra/integration.scheduler'
import { SqlIntegrationReadModel } from './infra/sql-integration-read-model'
import { SqlApiKeyRepository, SqlFulfillmentRepository, SqlIdempotencyStore } from './infra/sql-integration.repositories'
import { AdminIntegrationController } from './presentation/http/admin-integration.controller'
import { IntegrationController } from './presentation/http/integration.controller'
import { IntegrationKeyGuard } from './presentation/http/integration-key.guard'

/** API de integração para ERP (/integration/v1), webhooks de saída e a tela Configurações › Integrações. */
@Module({
  imports: [ProductsModule, OrdersModule, AuthModule],
  controllers: [IntegrationController, AdminIntegrationController],
  providers: [
    { provide: ApiKeyRepository, useClass: SqlApiKeyRepository },
    { provide: IdempotencyStore, useClass: SqlIdempotencyStore },
    { provide: FulfillmentRepository, useClass: SqlFulfillmentRepository },
    { provide: IntegrationReadModel, useClass: SqlIntegrationReadModel },
    { provide: SecretBox, useClass: AesSecretBox },
    { provide: WebhookSender, useClass: FetchWebhookSender },
    IntegrationKeyGuard,
    WebhookDispatcher,
    IntegrationScheduler,
    GetStoreInfoUseCase,
    IntegrationCatalogUseCases,
    SyncStockUseCase,
    IntegrationOrdersUseCases,
    IntegrationSettingsUseCases,
    ApiKeysUseCases,
    IntegrationStatusUseCases,
  ],
  // Fulfillment aparece em "Meus pedidos" e no detalhe do pedido no painel
  exports: [FulfillmentRepository],
})
export class IntegrationModule {}
