import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { ReservationStatus } from '../../domain/order-stock'

/** Peças de um produto separadas/baixadas para um pedido (uma linha por pedido + produto). */
@Entity({ name: 'stock_reservations' })
export class StockReservationOrmEntity {
  @PrimaryColumn({ type: 'uuid', name: 'order_id' })
  orderId: string

  @PrimaryColumn({ type: 'uuid', name: 'product_id' })
  productId: string

  @Column({ type: 'integer' })
  quantity: number

  @Column({ type: 'varchar', length: 12 })
  status: ReservationStatus

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date
}
