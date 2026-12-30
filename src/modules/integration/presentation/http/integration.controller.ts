import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseFilters, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import type { Response } from 'express'
import {
  GetStoreInfoUseCase,
  IntegrationCatalogUseCases,
  IntegrationOrdersUseCases,
  IntegrationSettingsUseCases,
  SyncStockUseCase,
} from '../../application/integration.use-cases'
import type { FulfillmentUpdate } from '../../domain/fulfillment'
import { IntegrationExceptionFilter } from './integration-exception.filter'
import { CurrentIntegrationClient, IntegrationKeyGuard, type IntegrationClient } from './integration-key.guard'
import {
  FulfillmentDto,
  IntegrationListQueryDto,
  IntegrationOrdersQueryDto,
  IntegrationSettingsDto,
  PatchProductDto,
  PutStockDto,
  WebhookDto,
} from './integration.dto'

const date = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : new Date(v))
const listQuery = ({ page, limit, updatedSince }: IntegrationListQueryDto) => ({
  page,
  limit,
  updatedSince: updatedSince ? new Date(updatedSince) : undefined,
})

/**
 * API de integração v1 (ERP: Synk e outros). Contrato em docs/api-integracao-v1.md.
 * Autenticação por chave (Bearer), 120 requisições por minuto por chave, erros em { error: { code, message } }.
 */
@ApiTags('Integração v1')
@ApiBearerAuth()
@UseGuards(IntegrationKeyGuard)
@UseFilters(IntegrationExceptionFilter)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller('integration/v1')
export class IntegrationController {
  constructor(
    private readonly store: GetStoreInfoUseCase,
    private readonly catalog: IntegrationCatalogUseCases,
    private readonly stock: SyncStockUseCase,
    private readonly orders: IntegrationOrdersUseCases,
    private readonly settings: IntegrationSettingsUseCases,
  ) {}

  @Get('store')
  getStore() {
    return this.store.execute()
  }

  @Get('products')
  listProducts(@Query() query: IntegrationListQueryDto) {
    return this.catalog.list(listQuery(query))
  }

  @Get('products/:sku')
  getProduct(@Param('sku') sku: string) {
    return this.catalog.get(sku)
  }

  @Patch('products/:sku')
  patchProduct(@Param('sku') sku: string, @Body() dto: PatchProductDto) {
    return this.catalog.patch(sku, dto)
  }

  @Put('stock')
  async putStock(
    @Body() dto: PutStockDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentIntegrationClient() client: IntegrationClient,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.stock.execute({
      apiKeyId: client.keyId,
      idempotencyKey,
      items: dto.items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
    })
    res.status(result.statusCode)
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true')
    return result.body
  }

  @Get('orders')
  listOrders(@Query() query: IntegrationOrdersQueryDto) {
    return this.orders.list({ ...listQuery(query), status: query.status })
  }

  @Get('orders/:id')
  getOrder(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id)
  }

  @Post('orders/:id/fulfillment')
  @HttpCode(200)
  fulfillment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FulfillmentDto) {
    const update: FulfillmentUpdate = {
      invoice: dto.invoice && { ...dto.invoice, issuedAt: date(dto.invoice.issuedAt) },
      shipment: dto.shipment && { ...dto.shipment, shippedAt: date(dto.shipment.shippedAt) },
      deliveredAt: date(dto.deliveredAt),
    }
    return this.orders.recordFulfillment(id, update)
  }

  @Put('webhook')
  registerWebhook(@Body() dto: WebhookDto) {
    return this.settings.registerWebhook(dto.url, dto.secret)
  }

  @Post('webhook/test')
  @HttpCode(200)
  testWebhook() {
    return this.settings.testWebhook()
  }

  @Put('settings')
  updateSettings(@Body() dto: IntegrationSettingsDto) {
    return this.settings.setStockManagedExternally(dto.stockManagedExternally)
  }
}
