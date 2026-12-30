import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'
import { JwtAuthGuard } from '../../../auth/presentation/http/jwt-auth.guard'
import { ApiKeysUseCases, IntegrationStatusUseCases } from '../../application/admin-integration.use-cases'
import { IntegrationSettingsUseCases } from '../../application/integration.use-cases'
import { StockManagement } from '../../../../shared/application/stock-management'
import type { ApiKey } from '../../domain/api-key'
import { DeliveryStatus, MAX_ATTEMPTS, type WebhookDelivery } from '../../domain/webhook-delivery'
import { IntegrationSettingsDto } from './integration.dto'

class CreateApiKeyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string
}

class DeliveriesQueryDto {
  @IsOptional()
  @IsIn(Object.values(DeliveryStatus))
  status?: DeliveryStatus
}

const iso = (d: Date | null) => (d ? d.toISOString() : null)

function presentKey(k: ApiKey) {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    permissions: k.permissions,
    lastUsedAt: iso(k.lastUsedAt),
    revokedAt: iso(k.revokedAt),
    createdAt: iso(k.createdAt),
  }
}

function presentDelivery(d: WebhookDelivery) {
  return {
    id: d.id,
    event: d.event,
    subjectId: d.subjectId,
    status: d.status,
    attempts: d.attempts,
    maxAttempts: MAX_ATTEMPTS,
    nextAttemptAt: iso(d.nextAttemptAt),
    lastAttemptAt: iso(d.lastAttemptAt),
    lastStatusCode: d.lastStatusCode,
    lastError: d.lastError,
    deliveredAt: iso(d.deliveredAt),
    createdAt: iso(d.createdAt),
  }
}

/** Configurações › Integrações no painel */
@ApiTags('Admin · Integrações')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/integration')
export class AdminIntegrationController {
  constructor(
    private readonly keys: ApiKeysUseCases,
    private readonly status: IntegrationStatusUseCases,
    private readonly settings: IntegrationSettingsUseCases,
    private readonly stock: StockManagement,
  ) {}

  @Get()
  async overview(@Query() { status }: DeliveriesQueryDto) {
    const [keys, s] = await Promise.all([this.keys.list(), this.status.status(status)])
    return { ...s, recent: s.recent.map(presentDelivery), keys: keys.map(presentKey) }
  }

  /** A chave em texto (`secret`) aparece só nesta resposta */
  @Post('keys')
  async createKey(@Body() { name }: CreateApiKeyDto) {
    const { key, secret } = await this.keys.generate(name)
    return { ...presentKey(key), secret }
  }

  @Delete('keys/:id')
  async revokeKey(@Param('id', ParseUUIDPipe) id: string) {
    return presentKey(await this.keys.revoke(id))
  }

  @Post('deliveries/:id/resend')
  @HttpCode(200)
  async resend(@Param('id', ParseUUIDPipe) id: string) {
    return presentDelivery(await this.status.resend(id))
  }

  /** Leve: o formulário de produto só precisa saber se o estoque está com o ERP */
  @Get('settings')
  async getSettings() {
    return { stockManagedExternally: await this.stock.isExternal() }
  }

  /** Desliga/liga o estoque somente leitura (ex.: se a integração com o ERP for desfeita) */
  @Put('settings')
  updateSettings(@Body() dto: IntegrationSettingsDto) {
    return this.settings.setStockManagedExternally(dto.stockManagedExternally)
  }
}
