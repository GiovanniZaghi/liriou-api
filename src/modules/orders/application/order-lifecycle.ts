import { Injectable } from '@nestjs/common'
import { IntegrationEvents } from '../../../shared/application/integration-events'
import { TransactionRunner } from '../../../shared/application/transaction'
import type { OrderStock } from '../../products/domain/order-stock'
import type { Product } from '../../products/domain/product'
import { StockLedger } from '../../products/domain/stock-ledger'
import type { CancelSource, Order } from '../domain/order'
import { OrderNotFoundError } from '../domain/order.errors'
import { OrderRepository } from '../domain/order.repository'
import { stockNeedsOf } from '../domain/order-stock-needs'

/**
 * Mudanças do pedido que mexem no estoque. Cada uma roda numa transação só, com o pedido travado:
 * status, reservas/baixas, movimentos e eventos para o ERP são gravados juntos (ou nada é gravado).
 * Como a transição do pedido é idempotente, repetir a chamada (webhook duplicado) não mexe no estoque de novo.
 */
@Injectable()
export class OrderLifecycle {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly orders: OrderRepository,
    private readonly ledger: StockLedger,
    private readonly events: IntegrationEvents,
  ) {}

  /** Pedido novo: grava e separa as peças. Lança StockUnavailableError se outra compra levou a última peça. */
  place(order: Order): Promise<void> {
    return this.tx.run(async () => {
      await this.orders.save(order)
      const needs = stockNeedsOf(order.items)
      const changed = await this.stock(order, [...needs.keys()], (s) => s.reserve(needs))
      await this.events.publish('order.created', order.id)
      await this.stockChanged(changed)
    })
  }

  /** Pagamento aprovado: baixa o que estava reservado. Retorna false se o pedido já estava pago (ou cancelado). */
  markPaid(orderId: string): Promise<boolean> {
    return this.tx.run(async () => {
      const order = await this.lock(orderId)
      let change: (s: OrderStock) => void
      if (order.markPaid()) change = (s) => s.commit()
      else if (order.markPaidAfterExpiry()) change = (s) => s.commitAfterExpiry()
      else return false

      await this.orders.updateStatus(order)
      const changed = await this.stock(order, [], change)
      await this.events.publish('order.paid', order.id)
      await this.stockChanged(changed)
      return true
    })
  }

  /** Cancela: libera a reserva ou devolve as peças de um pedido pago. Retorna false se já estava cancelado. */
  cancel(orderId: string, source: CancelSource, reason?: string | null): Promise<boolean> {
    return this.tx.run(async () => {
      const order = await this.lock(orderId)
      if (!order.cancel(source, reason)) return false
      await this.orders.updateStatus(order)
      const changed = await this.stock(order, [], (s) => s.release())
      await this.events.publish('order.cancelled', order.id)
      await this.stockChanged(changed)
      return true
    })
  }

  /**
   * Troca os itens (painel): reserva ou baixa só a diferença. `apply` recebe o pedido travado e devolve as linhas
   * novas; lança StockUnavailableError se o que entrou não tiver disponível.
   */
  replaceItems(orderId: string, apply: (order: Order) => void): Promise<Order> {
    return this.tx.run(async () => {
      const order = await this.lock(orderId)
      apply(order)
      await this.orders.save(order)
      const needs = stockNeedsOf(order.items)
      const mode = order.isPaid ? 'committed' : 'reserved'
      const changed = await this.stock(order, [...needs.keys()], (s) => s.adjust(needs, mode))
      await this.events.publish('order.updated', order.id)
      await this.stockChanged(changed)
      return order
    })
  }

  private async lock(orderId: string) {
    const order = await this.orders.lockById(orderId)
    if (!order) throw new OrderNotFoundError()
    return order
  }

  private stock(order: Order, productIds: string[], change: (s: OrderStock) => void) {
    return this.ledger.apply({ orderId: order.id, orderNumber: order.number }, productIds, change)
  }

  private async stockChanged(products: Product[]) {
    for (const p of products) await this.events.publish('stock.changed', p.id)
  }
}
