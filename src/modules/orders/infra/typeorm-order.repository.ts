import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, type EntityManager } from 'typeorm'
import { currentManager, inTransaction } from '../../../shared/infra/persistence/transaction-context'
import { Order } from '../domain/order'
import { OrderRepository } from '../domain/order.repository'
import { OrderItemOrmEntity, OrderOrmEntity } from './order.orm-entity'

@Injectable()
export class TypeOrmOrderRepository extends OrderRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super()
  }

  /** Participa da transação em andamento (TransactionRunner) ou abre uma só para esta gravação */
  private write<T>(work: (em: EntityManager) => Promise<T>): Promise<T> {
    return inTransaction() ? work(currentManager(this.dataSource)) : this.dataSource.transaction(work)
  }

  private get em() {
    return currentManager(this.dataSource)
  }

  async nextNumber() {
    const [{ n }] = await this.em.query(`SELECT nextval('order_number_seq')::int AS n`)
    return n as number
  }

  async save(order: Order) {
    await this.write(async (em) => {
      await em.getRepository(OrderOrmEntity).save({
        id: order.id,
        number: order.number,
        status: order.status,
        customerName: order.customer.name,
        customerEmail: order.customer.email,
        customerCpf: order.customer.cpf,
        customerPhone: order.customer.phone,
        customerBirthDate: order.customer.birthDate ?? null,
        shippingAddress: order.shippingAddress,
        shippingOptionId: order.shippingOption.id,
        shippingOptionLabel: order.shippingOption.label,
        shippingDetails: (({ id: _id, label: _label, ...details }) => details)(order.shippingOption),
        couponCode: order.couponCode,
        giftWrap: order.giftWrap,
        deliveredAt: order.deliveredAt,
        hiddenAt: order.hiddenAt,
        itemsEditedAt: order.itemsEditedAt,
        paidAt: order.paidAt,
        cancelledAt: order.cancelledAt,
        cancelSource: order.cancelSource,
        cancelReason: order.cancelReason,
        ...order.totals,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      })
      await em.getRepository(OrderItemOrmEntity).delete({ orderId: order.id })
      await em.getRepository(OrderItemOrmEntity).insert(order.items.map((i) => ({ ...i, orderId: order.id })))
    })
  }

  async updateVisibility(order: Order) {
    await this.em
      .getRepository(OrderOrmEntity)
      .update({ id: order.id }, { deliveredAt: order.deliveredAt, hiddenAt: order.hiddenAt, updatedAt: order.updatedAt })
  }

  async updateStatus(order: Order) {
    await this.em.getRepository(OrderOrmEntity).update(
      { id: order.id },
      {
        status: order.status,
        paidAt: order.paidAt,
        cancelledAt: order.cancelledAt,
        cancelSource: order.cancelSource,
        cancelReason: order.cancelReason,
        updatedAt: order.updatedAt,
      },
    )
  }

  async touch(orderId: string) {
    await this.em.getRepository(OrderOrmEntity).update({ id: orderId }, { updatedAt: new Date() })
  }

  async findById(id: string) {
    const row = await this.em.getRepository(OrderOrmEntity).findOneBy({ id })
    return row ? this.restore(row) : null
  }

  async lockById(id: string) {
    if (!inTransaction()) throw new Error('OrderRepository.lockById precisa rodar dentro de TransactionRunner.run')
    const row = await this.em
      .getRepository(OrderOrmEntity)
      .createQueryBuilder('o')
      .setLock('pessimistic_write')
      .where('o.id = :id', { id })
      .getOne()
    return row ? this.restore(row) : null
  }

  async findAwaitingPaymentBefore(createdBefore: Date, limit: number) {
    const rows = await this.em
      .getRepository(OrderOrmEntity)
      .createQueryBuilder('o')
      .select('o.id', 'id')
      .where('o.status = :status', { status: 'aguardando_pagamento' })
      .andWhere('o.created_at < :createdBefore', { createdBefore })
      .orderBy('o.created_at', 'ASC')
      .limit(limit)
      .getRawMany<{ id: string }>()
    return rows.map((r) => r.id)
  }

  private async restore(row: OrderOrmEntity) {
    const lines = await this.em.getRepository(OrderItemOrmEntity).findBy({ orderId: row.id })
    return Order.restore({
      id: row.id,
      number: row.number,
      status: row.status,
      customer: {
        name: row.customerName,
        email: row.customerEmail,
        cpf: row.customerCpf,
        phone: row.customerPhone,
        birthDate: row.customerBirthDate,
      },
      shippingAddress: row.shippingAddress,
      shippingOption: {
        id: row.shippingOptionId,
        label: row.shippingOptionLabel,
        carrier: row.shippingDetails?.carrier ?? null,
        carrierCode: row.shippingDetails?.carrierCode ?? null,
        service: row.shippingDetails?.service ?? null,
        deliveryDays: row.shippingDetails?.deliveryDays ?? null,
        quotedPriceCents: row.shippingDetails?.quotedPriceCents ?? null,
      },
      couponCode: row.couponCode,
      giftWrap: row.giftWrap,
      deliveredAt: row.deliveredAt,
      hiddenAt: row.hiddenAt,
      itemsEditedAt: row.itemsEditedAt,
      paidAt: row.paidAt,
      cancelledAt: row.cancelledAt,
      cancelSource: row.cancelSource,
      cancelReason: row.cancelReason,
      items: lines.map(({ orderId: _o, ...item }) => item),
      totals: {
        subtotalCents: row.subtotalCents,
        discountCents: row.discountCents,
        shippingCents: row.shippingCents,
        totalCents: row.totalCents,
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })
  }
}
