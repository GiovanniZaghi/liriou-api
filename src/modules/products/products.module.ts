import { DuplicateProductUseCase } from './application/use-cases/duplicate-product.use-case'
import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuthModule } from '../auth/auth.module'
import { KitContentsLoader } from './application/kit-contents'
import {
  CatalogContextLoader,
  GetCatalogProductUseCase,
  ListCatalogProductsUseCase,
} from './application/use-cases/catalog.use-cases'
import { DeleteProductGroupUseCase, ListProductGroupsUseCase, SaveProductGroupUseCase } from './application/use-cases/groups.use-cases'
import { GetKitCompositionUseCase, SaveKitCompositionUseCase } from './application/use-cases/kits.use-cases'
import { KitCompositionRepository } from './domain/kit-composition.repository'
import { ProductGroupRepository } from './domain/product-group.repository'
import { SqlKitCompositionRepository } from './infra/persistence/sql-kit-composition.repository'
import { SqlProductGroupRepository } from './infra/persistence/sql-product-group.repository'
import { AdminCatalogStructureController } from './presentation/http/admin-catalog-structure.controller'
import {
  CreateProductUseCase,
  DeleteProductUseCase,
  GetProductUseCase,
  ListProductsUseCase,
  UpdateProductUseCase,
} from './application/use-cases/manage-products.use-cases'
import {
  GetInventorySummaryUseCase,
  ListStockMovementsUseCase,
  RegisterStockMovementUseCase,
} from './application/use-cases/stock.use-cases'
import { ProductRepository } from './domain/product.repository'
import { ProductOrmEntity } from './infra/persistence/product.orm-entity'
import { StockMovementOrmEntity } from './infra/persistence/stock-movement.orm-entity'
import { TypeOrmProductRepository } from './infra/persistence/typeorm-product.repository'
import { StockLedger } from './domain/stock-ledger'
import { StockReservationOrmEntity } from './infra/persistence/stock-reservation.orm-entity'
import { TypeOrmStockLedger } from './infra/persistence/typeorm-stock-ledger'
import { AdminProductsController } from './presentation/http/admin-products.controller'
import { CatalogController } from './presentation/http/catalog.controller'

@Module({
  imports: [TypeOrmModule.forFeature([ProductOrmEntity, StockMovementOrmEntity, StockReservationOrmEntity]), AuthModule],
  controllers: [CatalogController, AdminProductsController, AdminCatalogStructureController],
  providers: [
    // Porta → adaptador: trocar de ORM/banco mexe só nesta linha
    { provide: ProductRepository, useClass: TypeOrmProductRepository },
    // Reserva/baixa/devolução por pedido (com lock na linha do produto)
    { provide: StockLedger, useClass: TypeOrmStockLedger },
    // Modelos (cores agrupadas) e composição dos kits
    { provide: ProductGroupRepository, useClass: SqlProductGroupRepository },
    { provide: KitCompositionRepository, useClass: SqlKitCompositionRepository },
    CatalogContextLoader,
    KitContentsLoader,
    ListProductGroupsUseCase,
    SaveProductGroupUseCase,
    DeleteProductGroupUseCase,
    GetKitCompositionUseCase,
    SaveKitCompositionUseCase,
    ListCatalogProductsUseCase,
    GetCatalogProductUseCase,
    ListProductsUseCase,
    GetProductUseCase,
    CreateProductUseCase,
    UpdateProductUseCase,
    DeleteProductUseCase,
    DuplicateProductUseCase,
    RegisterStockMovementUseCase,
    ListStockMovementsUseCase,
    GetInventorySummaryUseCase,
  ],
  // Sacola e pedidos resolvem o conteúdo dos kits (cores escolhidas)
  exports: [ProductRepository, StockLedger, ProductGroupRepository, KitCompositionRepository, KitContentsLoader],
})
export class ProductsModule {}
