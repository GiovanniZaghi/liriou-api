import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Env } from '../../../config/env'
import { INTEGRATION_EVENT_TYPES } from '../../../shared/application/integration-events'
import { TransactionRunner } from '../../../shared/application/transaction'
import { ValidationError } from '../../../shared/domain/domain-error'
import { decimalToCents, type Cents } from '../../../shared/domain/money'
import { OrderNotFoundError } from '../../orders/domain/order.errors'
import { OrderRepository } from '../../orders/domain/order.repository'
import type { ProductDetails } from '../../products/domain/product'
import { ProductRepository } from '../../products/domain/product.repository'
import {
  EncryptionNotConfiguredError,
  IdempotencyInProgressError,
  IdempotencyKeyRequiredError,
  IdempotencyKeyReusedError,
  SkuNotFoundError,
  WebhookNotConfiguredError,
} from '../domain/errors'
import { FulfillmentRepository, mergeFulfillment, EMPTY_FULFILLMENT, type FulfillmentUpdate } from '../domain/fulfillment'
import { parseWebhookTarget } from '../domain/integration-settings'
import { IdempotencyStore, IntegrationSettingsRepository, SecretBox, WebhookDeliveryRepository } from '../domain/ports'
import { WebhookDelivery } from '../domain/webhook-delivery'
import { IntegrationReadModel, type IntegrationProductView, type ListQuery } from './read-model'
import { WebhookDispatcher } from './webhook-dispatcher'

export const API_VERSION = '1'
const STOCK_REASON = 'Ajuste pelo Synk'

/** GET /store: teste de conexão */
@Injectable()
export class GetStoreInfoUseCase {
  constructor(
    private readonly settings: IntegrationSettingsRepository,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async execute() {
    const { stockManagedExternally } = await this.settings.get()
    return {
      name: this.config.get('STORE_NAME', { infer: true }) || 'Líriou',
      apiVersion: API_VERSION,
      currency: 'BRL',
      stockManagedExternally,
    }
  }
}

@Injectable()
export class IntegrationCatalogUseCases {
  constructor(
    private readonly read: IntegrationReadModel,
    private readonly products: ProductRepository,
  ) {}

  list(query: ListQuery) {
    return this.read.listProducts(query)
  }

  async get(sku: string) {
    const product = await this.read.productBySku(sku)
    if (!product) throw new SkuNotFoundError(sku)
    return product
  }

  /**
   * Edita nome, descrição, preço, preço "de" e ativo (vale a última alteração, venha de onde vier).
   * Não gera webhook product.updated: a mudança veio do próprio ERP (evita loop).
   */
  async patch(
    sku: string,
    input: { name?: string; description?: string; price?: string; compareAtPrice?: string | null; active?: boolean },
  ): Promise<IntegrationProductView> {
    const product = await this.products.findBySku(sku)
    if (!product) throw new SkuNotFoundError(sku)

    const changes: Partial<ProductDetails> = {}
    if (input.name !== undefined) changes.name = input.name
    if (input.description !== undefined) changes.description = input.description
    if (input.active !== undefined) changes.isActive = input.active
    if (input.price !== undefined) changes.priceCents = money(input.price, 'price')
    if (input.compareAtPrice !== undefined) {
      changes.compareAtPriceCents = input.compareAtPrice === null ? null : money(input.compareAtPrice, 'compareAtPrice') || null
    }
    product.update(changes)
    await this.products.save(product)
    return (await this.read.productBySku(product.sku))!
  }
}

function money(value: string, field: string): Cents {
  const cents = decimalToCents(value)
  if (cents === null) throw new ValidationError({ [field]: 'Use reais com ponto e até 2 casas, ex.: "129.90"' })
  return cents
}

export type StockItemStatus = 'updated' | 'unchanged' | 'not_found' | 'is_kit'
export interface StockItemResult {
  sku: string
  status: StockItemStatus
  onHand?: number
  available?: number
}

/**
 * PUT /stock: saldo físico absoluto por SKU, item a item (um SKU com problema não derruba os outros).
 * Com Idempotency-Key: a mesma chave (com o mesmo corpo) em até 24 h devolve a resposta original sem aplicar de novo.
 * Não gera webhook stock.changed (a mudança veio do próprio ERP).
 */
@Injectable()
export class SyncStockUseCase {
  constructor(
    private readonly products: ProductRepository,
    private readonly read: IntegrationReadModel,
    private readonly idempotency: IdempotencyStore,
  ) {}

  async execute(input: {
    apiKeyId: string
    idempotencyKey: string | undefined
    items: { sku: string; quantity: number }[]
  }): Promise<{ statusCode: number; body: { results: StockItemResult[] }; replayed: boolean }> {
    const key = input.idempotencyKey?.trim()
    if (!key) throw new IdempotencyKeyRequiredError()
    if (key.length > 100) throw new ValidationError({ 'Idempotency-Key': 'Use no máximo 100 caracteres' })

    const requestHash = createHash('sha256').update(JSON.stringify(input.items)).digest('hex')
    const begun = await this.idempotency.begin(input.apiKeyId, key, requestHash, new Date())
    if (begun.state === 'replay') return { statusCode: begun.statusCode, body: begun.body as { results: StockItemResult[] }, replayed: true }
    if (begun.state === 'mismatch') throw new IdempotencyKeyReusedError()
    if (begun.state === 'in_progress') throw new IdempotencyInProgressError()

    try {
      const results: StockItemResult[] = []
      for (const item of input.items) results.push(await this.apply(item.sku, item.quantity))
      const body = { results }
      await this.idempotency.complete(input.apiKeyId, key, 200, body)
      return { statusCode: 200, body, replayed: false }
    } catch (err) {
      // Erro inesperado (ex.: banco fora): libera a chave para o ERP tentar de novo
      await this.idempotency.abort(input.apiKeyId, key)
      throw err
    }
  }

  private async apply(sku: string, quantity: number): Promise<StockItemResult> {
    const view = await this.read.productBySku(sku)
    if (!view) return { sku, status: 'not_found' }
    if (view.isKit) return { sku: view.sku, status: 'is_kit', onHand: view.stock.onHand, available: view.stock.available }

    const { product, movement } = await this.products.changeStock(view.id, (p) => p.setOnHand(quantity, { reason: STOCK_REASON }))
    return { sku: view.sku, status: movement ? 'updated' : 'unchanged', onHand: product.stock, available: product.available }
  }
}

@Injectable()
export class IntegrationOrdersUseCases {
  constructor(
    private readonly read: IntegrationReadModel,
    private readonly orders: OrderRepository,
    private readonly fulfillments: FulfillmentRepository,
    private readonly tx: TransactionRunner,
  ) {}

  list(query: ListQuery) {
    return this.read.listOrders(query)
  }

  async get(id: string) {
    const order = await this.read.orderById(id)
    if (!order) throw new OrderNotFoundError()
    return order
  }

  /**
   * Nota fiscal, envio e entrega informados pelo ERP (blocos cumulativos). Entrega informada num pedido pago
   * também marca o pedido como entregue no painel. Não gera webhook order.updated (veio do próprio ERP).
   */
  async recordFulfillment(id: string, update: FulfillmentUpdate) {
    await this.tx.run(async () => {
      const order = await this.orders.lockById(id)
      if (!order) throw new OrderNotFoundError()
      const current = (await this.fulfillments.get(id)) ?? EMPTY_FULFILLMENT
      await this.fulfillments.save(id, mergeFulfillment(current, update))
      if (update.deliveredAt && order.isPaid && order.markDelivered()) await this.orders.updateVisibility(order)
      else await this.orders.touch(id)
    })
    return this.get(id)
  }
}

@Injectable()
export class IntegrationSettingsUseCases {
  constructor(
    private readonly settings: IntegrationSettingsRepository,
    private readonly secrets: SecretBox,
    private readonly deliveries: WebhookDeliveryRepository,
    private readonly dispatcher: WebhookDispatcher,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** PUT /webhook: URL e segredo do HMAC (guardado criptografado) */
  async registerWebhook(url: string, secret: string) {
    if (!this.secrets.isConfigured) throw new EncryptionNotConfiguredError()
    const target = parseWebhookTarget(url, secret, this.config.get('NODE_ENV', { infer: true }) !== 'production')
    const current = await this.settings.get()
    await this.settings.save({
      ...current,
      webhookUrl: target.url,
      webhookSecretEncrypted: this.secrets.encrypt(target.secret),
      webhookUpdatedAt: new Date(),
    })
    return { url: target.url, events: INTEGRATION_EVENT_TYPES }
  }

  /** POST /webhook/test: manda um ping agora e devolve o resultado (fica registrado como um evento) */
  async testWebhook() {
    const { webhookUrl } = await this.settings.get()
    if (!webhookUrl) throw new WebhookNotConfiguredError()
    const ping = WebhookDelivery.enqueue('ping', null)
    await this.deliveries.insert(ping)
    const outcome = await this.dispatcher.deliver(ping)
    // Teste não entra no ciclo de novas tentativas: o resultado já volta na resposta
    if (!outcome.delivered) {
      ping.stopRetrying()
      await this.deliveries.save(ping)
    }
    return { id: ping.id, delivered: outcome.delivered, statusCode: outcome.statusCode, error: outcome.error }
  }

  /** PUT /settings (ERP) e chave no painel */
  async setStockManagedExternally(value: boolean) {
    const current = await this.settings.get()
    await this.settings.save({ ...current, stockManagedExternally: value })
    return { stockManagedExternally: value }
  }
}
