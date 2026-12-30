import { Product } from '../../domain/product'
import { StockMovement } from '../../domain/stock-movement'
import { ProductOrmEntity } from './product.orm-entity'
import { StockMovementOrmEntity } from './stock-movement.orm-entity'

export const ProductMapper = {
  toDomain(row: ProductOrmEntity): Product {
    const { deletedAt: _deleted, ...props } = row
    return Product.restore({ ...props, gallery: row.gallery ?? [] })
  },

  /**
   * Saldo e reserva ficam de fora: só mudam por movimentação (com lock). Assim salvar uma edição feita
   * sobre uma leitura antiga não desfaz uma venda que aconteceu no meio (produto novo nasce com 0).
   */
  toOrm(product: Product): ProductOrmEntity {
    const { stock: _stock, reserved: _reserved, ...rest } = product.toSnapshot()
    return Object.assign(new ProductOrmEntity(), rest)
  },
}

export const StockMovementMapper = {
  toDomain(row: StockMovementOrmEntity): StockMovement {
    return StockMovement.restore({ ...row })
  },

  toOrm(m: StockMovement): StockMovementOrmEntity {
    return Object.assign(new StockMovementOrmEntity(), {
      id: m.id,
      productId: m.productId,
      orderId: m.orderId,
      type: m.type,
      quantity: m.quantity,
      balanceAfter: m.balanceAfter,
      reason: m.reason,
      createdBy: m.createdBy,
      createdAt: m.createdAt,
    })
  },
}
