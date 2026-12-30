import { Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuthModule } from '../auth/auth.module'
import { CartModule } from '../cart/cart.module'
import { ProductsModule } from '../products/products.module'
import { AdminOrdersQuery } from './application/admin-orders.query'
import {
  CancelOrderUseCase,
  GetAdminOrderUseCase,
  GetOrdersSummaryUseCase,
  HideOrderUseCase,
  ListAdminOrdersUseCase,
  MarkOrderDeliveredUseCase,
  UnhideOrderUseCase,
} from './application/admin-orders.use-cases'
import { EditOrderItemsUseCase } from './application/edit-order-items.use-case'
import { CustomerOrdersQuery } from './application/customer-orders.query'
import { CustomerLoginUseCase, ListCustomerOrdersUseCase } from './application/customer-orders.use-cases'
import { GetOrderUseCase, PlaceOrderUseCase } from './application/orders.use-cases'
import { OrderLifecycle } from './application/order-lifecycle'
import { CustomerTokenService } from './domain/customer-session'
import { OrderRepository } from './domain/order.repository'
import { OrderItemOrmEntity, OrderOrmEntity } from './infra/order.orm-entity'
import { JwtCustomerTokenService } from './infra/jwt-customer-token.service'
import { SqlAdminOrdersQuery } from './infra/sql-admin-orders.query'
import { SqlCustomerOrdersQuery } from './infra/sql-customer-orders.query'
import { TypeOrmOrderRepository } from './infra/typeorm-order.repository'
import { AdminOrdersController } from './presentation/http/admin-orders.controller'
import { CustomerAuthGuard } from './presentation/http/customer-auth.guard'
import { CustomerOrdersController } from './presentation/http/customer-orders.controller'
import { OrdersController } from './presentation/http/orders.controller'

@Module({
  imports: [TypeOrmModule.forFeature([OrderOrmEntity, OrderItemOrmEntity]), CartModule, ProductsModule, AuthModule, JwtModule.register({})],
  controllers: [OrdersController, AdminOrdersController, CustomerOrdersController],
  providers: [
    { provide: OrderRepository, useClass: TypeOrmOrderRepository },
    // Leitura do dashboard (SQL direto, sem passar pelo agregado)
    { provide: AdminOrdersQuery, useClass: SqlAdminOrdersQuery },
    // Área da cliente: login por CPF + e-mail da compra, token próprio (separado do admin)
    { provide: CustomerOrdersQuery, useClass: SqlCustomerOrdersQuery },
    { provide: CustomerTokenService, useClass: JwtCustomerTokenService },
    CustomerAuthGuard,
    CustomerLoginUseCase,
    ListCustomerOrdersUseCase,
    PlaceOrderUseCase,
    GetOrderUseCase,
    GetOrdersSummaryUseCase,
    ListAdminOrdersUseCase,
    GetAdminOrderUseCase,
    MarkOrderDeliveredUseCase,
    HideOrderUseCase,
    UnhideOrderUseCase,
    EditOrderItemsUseCase,
    CancelOrderUseCase,
    // Pedido + estoque + eventos na mesma transação
    OrderLifecycle,
  ],
  // Avaliações usam a sessão da cliente e a leitura do pedido
  exports: [OrderRepository, OrderLifecycle, CustomerOrdersQuery, CustomerTokenService, CustomerAuthGuard],
})
export class OrdersModule {}
