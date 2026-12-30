import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { toReais } from '../../../../shared/domain/money'
import { isoDate } from '../../../../shared/presentation/http/format'
import { presentPaginated } from '../../../../shared/presentation/http/paginated.presenter'
import { PaginationQueryDto } from '../../../../shared/presentation/http/pagination-query.dto'
import { JwtAuthGuard } from '../../../auth/presentation/http/jwt-auth.guard'
import type { AdminOrderDetail, AdminOrderRow } from '../../application/admin-orders.query'
import {
  CancelOrderUseCase,
  GetAdminOrderUseCase,
  GetOrdersSummaryUseCase,
  HideOrderUseCase,
  ListAdminOrdersUseCase,
  MarkOrderDeliveredUseCase,
  UnhideOrderUseCase,
} from '../../application/admin-orders.use-cases'
import { EditOrderItemsUseCase, type EditOrderItemsResult } from '../../application/edit-order-items.use-case'
import { CANCEL_REASON_MAX, MAX_ITEM_QUANTITY, OrderStatus } from '../../domain/order'

export class CancelOrderDto {
  /** Motivo (opcional), aparece no pedido e no histórico de estoque */
  @IsOptional()
  @IsString()
  @MaxLength(CANCEL_REASON_MAX)
  reason?: string
}

export class ListAdminOrdersQueryDto extends PaginationQueryDto {
  /** Número do pedido, nome, e-mail, telefone ou CPF */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string

  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus

  /** true = pagos que ainda não têm etiqueta */
  @IsOptional()
  @Transform(({ obj }) => obj.toShip === true || obj.toShip === 'true')
  @IsBoolean()
  toShip?: boolean

  /** true = só os ocultos (entregues) */
  @IsOptional()
  @Transform(({ obj }) => obj.hidden === true || obj.hidden === 'true')
  @IsBoolean()
  hidden?: boolean

  @IsOptional()
  @IsEmail()
  email?: string
}

export class EditOrderItemDto {
  /** Linha que já estava no pedido (items[].lineKey do detalhe) */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  lineKey?: string

  @IsUUID('all', { message: 'Produto inválido' })
  productId: string

  @IsInt({ message: 'A quantidade deve ser um número inteiro' })
  @Min(1, { message: 'A quantidade mínima é 1' })
  @Max(MAX_ITEM_QUANTITY, { message: `A quantidade máxima é ${MAX_ITEM_QUANTITY}` })
  quantity: number
}

export class EditOrderItemsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'O pedido precisa de pelo menos 1 item' })
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => EditOrderItemDto)
  items: EditOrderItemDto[]

  /** true = só calcula (prévia), sem gravar */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean
}

function presentEditResult({ order, previousTotalCents, saved }: EditOrderItemsResult) {
  return {
    saved,
    items: order.items.map((i) => ({
      lineKey: i.lineKey,
      kitContents: i.kitContents,
      productId: i.productId,
      name: i.productName,
      sku: i.sku,
      image: i.imageUrl,
      unitPrice: toReais(i.unitPriceCents),
      quantity: i.quantity,
      lineTotal: toReais(i.unitPriceCents * i.quantity),
    })),
    totals: {
      subtotal: toReais(order.totals.subtotalCents),
      discount: toReais(order.totals.discountCents),
      shipping: toReais(order.totals.shippingCents),
      total: toReais(order.totals.totalCents),
    },
    previousTotal: toReais(previousTotalCents),
    /** Positivo = cobrar da cliente; negativo = devolver */
    difference: toReais(order.totals.totalCents - previousTotalCents),
  }
}

export function presentAdminOrderRow(o: AdminOrderRow) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    customer: o.customer,
    city: o.city,
    state: o.state,
    itemCount: o.itemCount,
    total: toReais(o.totalCents),
    giftWrap: o.giftWrap,
    payment: o.payment,
    shipment: o.shipment,
    stage: o.stage,
    deliveredAt: o.deliveredAt ? isoDate(new Date(o.deliveredAt)) : null,
    hiddenAt: o.hiddenAt ? isoDate(new Date(o.hiddenAt)) : null,
    paidAt: o.paidAt ? isoDate(new Date(o.paidAt)) : null,
    cancellation: o.cancellation
      ? { at: isoDate(new Date(o.cancellation.at)), source: o.cancellation.source, reason: o.cancellation.reason }
      : null,
    erp: o.erp ? { ...o.erp, deliveredAt: o.erp.deliveredAt ? isoDate(new Date(o.erp.deliveredAt)) : null } : null,
    createdAt: isoDate(new Date(o.createdAt)),
  }
}

function presentAdminOrderDetail(o: AdminOrderDetail) {
  return {
    ...presentAdminOrderRow(o),
    customer: o.customer,
    shippingAddress: o.shippingAddress,
    shippingLabel: o.shippingLabel,
    couponCode: o.couponCode,
    items: o.items.map((i) => ({
      lineKey: i.lineKey,
      kitContents: i.kitContents,
      productId: i.productId,
      name: i.name,
      sku: i.sku,
      image: i.image,
      unitPrice: toReais(i.unitPriceCents),
      quantity: i.quantity,
      lineTotal: toReais(i.unitPriceCents * i.quantity),
      colorName: i.colorName,
      colorHex: i.colorHex,
    })),
    totals: {
      subtotal: toReais(o.totals.subtotalCents),
      discount: toReais(o.totals.discountCents),
      shipping: toReais(o.totals.shippingCents),
      total: toReais(o.totals.totalCents),
    },
    payments: o.payments.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      statusDetail: p.statusDetail,
      amount: toReais(p.amountCents),
      installments: p.installments,
      createdAt: isoDate(new Date(p.createdAt)),
    })),
    itemsEditedAt: o.itemsEditedAt ? isoDate(new Date(o.itemsEditedAt)) : null,
    updatedAt: isoDate(new Date(o.updatedAt)),
  }
}

/** Pedidos para o dashboard: indicadores, lista com filtros e detalhe completo. */
@ApiTags('Admin · Pedidos')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(
    private readonly getSummary: GetOrdersSummaryUseCase,
    private readonly listOrders: ListAdminOrdersUseCase,
    private readonly getOrder: GetAdminOrderUseCase,
    private readonly markDelivered: MarkOrderDeliveredUseCase,
    private readonly hide: HideOrderUseCase,
    private readonly unhide: UnhideOrderUseCase,
    private readonly editItems: EditOrderItemsUseCase,
    private readonly cancelOrder: CancelOrderUseCase,
  ) {}

  /** Declarado antes de :id para não colidir com a rota */
  @Get('summary')
  async summary() {
    const { paidValueCents, awaitingValueCents, ...counts } = await this.getSummary.execute()
    return { ...counts, paidValue: toReais(paidValueCents), awaitingValue: toReais(awaitingValueCents) }
  }

  @Get()
  async list(@Query() { page, pageSize, ...filters }: ListAdminOrdersQueryDto) {
    return presentPaginated(await this.listOrders.execute({ filters, page: { page, pageSize } }), presentAdminOrderRow)
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return presentAdminOrderDetail(await this.getOrder.execute(id))
  }

  /** Check "Entregue / Recebido pela cliente" (oculta da fila) */
  @Post(':id/delivered')
  @HttpCode(204)
  async delivered(@Param('id', ParseUUIDPipe) id: string) {
    await this.markDelivered.execute(id)
  }

  /** Desfaz o entregue (o pedido volta para a fila). Mesmo efeito de desocultar. */
  @Delete(':id/delivered')
  @HttpCode(204)
  async undoDelivered(@Param('id', ParseUUIDPipe) id: string) {
    await this.unhide.execute(id)
  }

  /** Ocultar da fila (ex.: pedido de teste), sem marcar como entregue */
  @Post(':id/hidden')
  @HttpCode(204)
  async hideOrder(@Param('id', ParseUUIDPipe) id: string) {
    await this.hide.execute(id)
  }

  /** Desocultar: volta para a fila ativa */
  @Delete(':id/hidden')
  @HttpCode(204)
  async unhideOrder(@Param('id', ParseUUIDPipe) id: string) {
    await this.unhide.execute(id)
  }

  /** Cancela o pedido (libera/devolve o estoque). Idempotente: cancelar de novo não muda nada. */
  @Post(':id/cancel')
  @HttpCode(204)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() { reason }: CancelOrderDto) {
    await this.cancelOrder.execute({ id, reason })
  }

  /** Troca de itens (cor/produto/quantidade) com recálculo do valor. dryRun = só a prévia. */
  @Put(':id/items')
  async replaceItems(@Param('id', ParseUUIDPipe) id: string, @Body() { items, dryRun }: EditOrderItemsDto) {
    return presentEditResult(await this.editItems.execute({ orderId: id, items, dryRun }))
  }
}
