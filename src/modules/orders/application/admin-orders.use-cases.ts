import { Injectable } from '@nestjs/common'
import type { Paginated, PageRequest } from '../../../shared/application/pagination'
import type { UseCase } from '../../../shared/application/use-case'
import { IntegrationEvents } from '../../../shared/application/integration-events'
import { CancelSource } from '../domain/order'
import { OrderNotFoundError } from '../domain/order.errors'
import { OrderLifecycle } from './order-lifecycle'
import { OrderRepository } from '../domain/order.repository'
import {
  AdminOrdersQuery,
  type AdminOrderDetail,
  type AdminOrderFilters,
  type AdminOrderRow,
  type AdminOrdersSummary,
} from './admin-orders.query'

@Injectable()
export class GetOrdersSummaryUseCase implements UseCase<void, AdminOrdersSummary> {
  constructor(private readonly orders: AdminOrdersQuery) {}

  execute() {
    return this.orders.summary()
  }
}

@Injectable()
export class ListAdminOrdersUseCase
  implements UseCase<{ filters: AdminOrderFilters; page: PageRequest }, Paginated<AdminOrderRow>>
{
  constructor(private readonly orders: AdminOrdersQuery) {}

  execute({ filters, page }: { filters: AdminOrderFilters; page: PageRequest }) {
    return this.orders.list(filters, page)
  }
}

@Injectable()
export class GetAdminOrderUseCase implements UseCase<string, AdminOrderDetail> {
  constructor(private readonly orders: AdminOrdersQuery) {}

  async execute(id: string) {
    const order = await this.orders.detail(id)
    if (!order) throw new OrderNotFoundError()
    return order
  }
}

/** Check "Entregue / Recebido pela cliente": tira o pedido da fila principal (vai para Ocultos). */
@Injectable()
export class MarkOrderDeliveredUseCase implements UseCase<string, void> {
  constructor(
    private readonly orders: OrderRepository,
    private readonly events: IntegrationEvents,
  ) {}

  async execute(id: string) {
    const order = await this.orders.findById(id)
    if (!order) throw new OrderNotFoundError()
    if (!order.markDelivered()) return
    await this.orders.updateVisibility(order)
    await this.events.publish('order.updated', order.id)
  }
}

/**
 * Botão "Cancelar pedido" no painel (motivo opcional). Libera a reserva ou devolve as peças de um pedido pago.
 * O estorno do dinheiro, se houver, é feito no Mercado Pago.
 */
@Injectable()
export class CancelOrderUseCase implements UseCase<{ id: string; reason?: string | null }, boolean> {
  constructor(private readonly lifecycle: OrderLifecycle) {}

  execute({ id, reason }: { id: string; reason?: string | null }) {
    return this.lifecycle.cancel(id, CancelSource.PAINEL, reason)
  }
}

/** "Ocultar" (ex.: pedido de teste): sai da fila principal e dos indicadores. */
@Injectable()
export class HideOrderUseCase implements UseCase<string, void> {
  constructor(private readonly orders: OrderRepository) {}

  async execute(id: string) {
    const order = await this.orders.findById(id)
    if (!order) throw new OrderNotFoundError()
    if (order.hide()) await this.orders.updateVisibility(order)
  }
}

/** "Desocultar": o pedido volta para a fila ativa (desfaz oculto e entregue). */
@Injectable()
export class UnhideOrderUseCase implements UseCase<string, void> {
  constructor(private readonly orders: OrderRepository) {}

  async execute(id: string) {
    const order = await this.orders.findById(id)
    if (!order) throw new OrderNotFoundError()
    if (order.unhide()) await this.orders.updateVisibility(order)
  }
}
