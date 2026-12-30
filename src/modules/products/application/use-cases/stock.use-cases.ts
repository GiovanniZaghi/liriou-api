import { Injectable } from '@nestjs/common'
import { IntegrationEvents } from '../../../../shared/application/integration-events'
import type { Paginated, PageRequest } from '../../../../shared/application/pagination'
import { StockManagedExternallyError, StockManagement } from '../../../../shared/application/stock-management'
import { TransactionRunner } from '../../../../shared/application/transaction'
import { BusinessRuleError } from '../../../../shared/domain/domain-error'
import { KitCompositionRepository } from '../../domain/kit-composition.repository'
import type { UseCase } from '../../../../shared/application/use-case'
import type { Product } from '../../domain/product'
import { ProductNotFoundError } from '../../domain/product.errors'
import { ProductRepository, type InventorySummary } from '../../domain/product.repository'
import type { StockMovement, StockMovementType } from '../../domain/stock-movement'

export class KitStockFromComponentsError extends BusinessRuleError {
  constructor() {
    super('Este kit usa o estoque das peças que o compõem. Lance a entrada/saída nas peças.', 'KIT_STOCK_FROM_COMPONENTS')
  }
}

export interface RegisterStockMovementInput {
  productId: string
  type: StockMovementType.ENTRADA | StockMovementType.SAIDA
  quantity: number
  reason?: string
  adminId?: string
}

@Injectable()
export class RegisterStockMovementUseCase
  implements UseCase<RegisterStockMovementInput, { product: Product; movement: StockMovement }>
{
  constructor(
    private readonly products: ProductRepository,
    private readonly compositions: KitCompositionRepository,
    private readonly management: StockManagement,
    private readonly tx: TransactionRunner,
    private readonly events: IntegrationEvents,
  ) {}

  async execute({ productId, type, quantity, reason, adminId }: RegisterStockMovementInput) {
    if (await this.management.isExternal()) throw new StockManagedExternallyError()
    const composition = (await this.compositions.findByKitIds([productId])).get(productId)
    if (composition && !composition.isEmpty) throw new KitStockFromComponentsError()
    return this.tx.run(async () => {
      const result = await this.products.changeStock(productId, (product) =>
        product.moveStock(type, quantity, { reason, by: adminId }),
      )
      await this.events.publish('stock.changed', productId)
      return result
    })
  }
}

@Injectable()
export class GetInventorySummaryUseCase implements UseCase<void, InventorySummary> {
  constructor(private readonly products: ProductRepository) {}

  execute() {
    return this.products.summary()
  }
}

@Injectable()
export class ListStockMovementsUseCase
  implements UseCase<{ productId: string; page: PageRequest }, Paginated<StockMovement>>
{
  constructor(private readonly products: ProductRepository) {}

  async execute({ productId, page }: { productId: string; page: PageRequest }) {
    if (!(await this.products.findById(productId))) throw new ProductNotFoundError()
    return this.products.listMovements(productId, page)
  }
}
