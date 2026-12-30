import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import { currentManager, inTransaction } from '../../../../shared/infra/persistence/transaction-context'
import { OrderStock, type OrderStockRef, type ReservationLine } from '../../domain/order-stock'
import type { Product } from '../../domain/product'
import { StockLedger } from '../../domain/stock-ledger'
import { ProductMapper, StockMovementMapper } from './product.mapper'
import { ProductOrmEntity } from './product.orm-entity'
import { StockMovementOrmEntity } from './stock-movement.orm-entity'
import { StockReservationOrmEntity } from './stock-reservation.orm-entity'

@Injectable()
export class TypeOrmStockLedger extends StockLedger {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super()
  }

  async apply(ref: OrderStockRef, productIds: readonly string[], change: (stock: OrderStock) => void): Promise<Product[]> {
    // Sem transação o lock acabaria no fim da consulta e não protegeria nada
    if (!inTransaction()) throw new Error('StockLedger.apply precisa rodar dentro de TransactionRunner.run')
    const em = currentManager(this.dataSource)

    const rows = await em
      .getRepository(StockReservationOrmEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.order_id = :orderId', { orderId: ref.orderId })
      .getMany()
    const lines = new Map<string, ReservationLine>(
      rows.map((r) => [r.productId, { productId: r.productId, quantity: r.quantity, status: r.status }]),
    )

    // Ordem fixa por id: dois pedidos com os mesmos produtos travam na mesma sequência (sem deadlock)
    const ids = [...new Set([...productIds, ...lines.keys()])].sort()
    const products = ids.length
      ? await em
          .getRepository(ProductOrmEntity)
          .createQueryBuilder('p')
          .withDeleted()
          .setLock('pessimistic_write')
          .where({ id: In(ids) })
          .orderBy('p.id')
          .getMany()
      : []

    const stock = new OrderStock(ref, new Map(products.map((row) => [row.id, ProductMapper.toDomain(row)])), lines)
    change(stock)

    for (const p of stock.dirtyProducts) {
      await em.getRepository(ProductOrmEntity).update({ id: p.id }, { stock: p.stock, reserved: p.reserved, updatedAt: p.updatedAt })
    }
    if (stock.dirtyLines.length) {
      await em
        .getRepository(StockReservationOrmEntity)
        .upsert(stock.dirtyLines.map((l) => ({ orderId: ref.orderId, ...l })), ['orderId', 'productId'])
    }
    if (stock.movements.length) {
      await em.getRepository(StockMovementOrmEntity).insert(stock.movements.map(StockMovementMapper.toOrm))
    }
    return stock.dirtyProducts
  }
}
