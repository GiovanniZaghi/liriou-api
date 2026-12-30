import type { OrderStock, OrderStockRef } from './order-stock'
import type { Product } from './product'

/**
 * Porta do estoque por pedido. Precisa rodar dentro de `TransactionRunner.run`, junto com a mudança do pedido.
 * A implementação trava (FOR UPDATE) as linhas de reserva do pedido e os produtos envolvidos, sempre na mesma
 * ordem (evita deadlock), aplica `change` e grava produtos, reservas e movimentos.
 */
export abstract class StockLedger {
  /**
   * @param productIds produtos que o pedido vai precisar além dos que já têm reserva
   * @returns produtos cujo saldo/reserva mudou (para avisar o ERP)
   */
  abstract apply(ref: OrderStockRef, productIds: readonly string[], change: (stock: OrderStock) => void): Promise<Product[]>
}
