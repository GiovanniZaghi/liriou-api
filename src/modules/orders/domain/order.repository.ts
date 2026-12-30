import type { Order } from './order'

export abstract class OrderRepository {
  /** Próximo número amigável do pedido (#1001...) */
  abstract nextNumber(): Promise<number>
  abstract save(order: Order): Promise<void>
  abstract findById(id: string): Promise<Order | null>
  /** Carrega travando a linha até o fim da transação (TransactionRunner): serializa pagamento/cancelamento */
  abstract lockById(id: string): Promise<Order | null>
  /** Grava status e datas de pagamento/cancelamento */
  abstract updateStatus(order: Order): Promise<void>
  /** Grava só entregue/oculto (o que tira o pedido da fila principal) */
  abstract updateVisibility(order: Order): Promise<void>
  /** Marca o pedido como alterado (ex.: dados de envio informados pelo ERP) */
  abstract touch(orderId: string): Promise<void>
  /** Ids de pedidos aguardando pagamento criados antes da data (candidatos a vencer), os mais antigos primeiro */
  abstract findAwaitingPaymentBefore(createdBefore: Date, limit: number): Promise<string[]>
}
