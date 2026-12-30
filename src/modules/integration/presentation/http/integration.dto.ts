import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import { OrderStatus } from '../../../orders/domain/order'
import { WEBHOOK_SECRET_MAX, WEBHOOK_SECRET_MIN } from '../../domain/integration-settings'

const MONEY = /^\d{1,9}(\.\d{1,2})?$/
const MONEY_MSG = 'Use reais em texto com ponto e até 2 casas, ex.: "129.90"'

export class IntegrationListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit: number = 100

  /** Só registros com updatedAt >= esta data (ISO 8601) */
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'updatedSince deve ser uma data ISO 8601' })
  updatedSince?: string
}

export class IntegrationOrdersQueryDto extends IntegrationListQueryDto {
  @IsOptional()
  @IsIn(Object.values(OrderStatus))
  status?: OrderStatus
}

export class PatchProductDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  name?: string

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string

  @IsOptional()
  @IsString()
  @Matches(MONEY, { message: MONEY_MSG })
  price?: string

  /** null remove o preço "de" */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(MONEY, { message: MONEY_MSG })
  compareAtPrice?: string | null

  @IsOptional()
  @IsBoolean()
  active?: boolean
}

export class StockItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  sku: string

  /** Saldo físico absoluto */
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  quantity: number
}

export class PutStockDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StockItemDto)
  items: StockItemDto[]
}

class InvoiceDto {
  @IsString()
  @Matches(/^\d{44}$/, { message: 'A chave da nota fiscal tem 44 dígitos' })
  key: string

  @IsOptional() @IsString() @MaxLength(20) number?: string
  @IsOptional() @IsString() @MaxLength(5) series?: string
  @IsOptional() @IsUrl({ protocols: ['https', 'http'], require_protocol: true }) @MaxLength(2000) pdfUrl?: string
  @IsOptional() @IsISO8601({ strict: true }) issuedAt?: string
}

class ShipmentDto {
  @IsOptional() @IsString() @MaxLength(80) carrier?: string
  @IsOptional() @IsString() @MaxLength(60) trackingCode?: string
  @IsOptional() @IsUrl({ protocols: ['https', 'http'], require_protocol: true }) @MaxLength(2000) trackingUrl?: string
  @IsOptional() @IsISO8601({ strict: true }) shippedAt?: string
}

export class FulfillmentDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => InvoiceDto)
  invoice?: InvoiceDto

  @IsOptional()
  @ValidateNested()
  @Type(() => ShipmentDto)
  shipment?: ShipmentDto

  /** null desfaz a entrega informada */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  deliveredAt?: string | null
}

export class WebhookDto {
  @IsString()
  @MaxLength(2000)
  url: string

  @IsString()
  @MinLength(WEBHOOK_SECRET_MIN)
  @MaxLength(WEBHOOK_SECRET_MAX)
  secret: string
}

export class IntegrationSettingsDto {
  @IsBoolean()
  stockManagedExternally: boolean
}
