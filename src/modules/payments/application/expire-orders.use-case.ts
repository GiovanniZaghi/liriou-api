import { Injectable, Logger } from '@nestjs/common'
import type { UseCase } from '../../../shared/application/use-case'
import { OrderLifecycle } from '../../orders/application/order-lifecycle'
import { CancelSource } from '../../orders/domain/order'
import { OrderRepository } from '../../orders/domain/order.repository'
import { expiryDecision, UNPAID_ORDER_TTL_MS } from '../domain/order-expiry'
import { PaymentStatus } from '../domain/payment'
import { PaymentGateway } from '../domain/payment-gateway'
import { PaymentRepository } from '../domain/payment.repository'
import { syncOrder } from './payments.use-cases'

const BATCH = 50
export const EXPIRED_REASON = 'Pagamento não realizado no prazo'

/**
 * Cancela pedidos aguardando pagamento que venceram, liberando as peças reservadas.
 * Antes de cancelar um Pix/boleto vencido, confere no gateway: se foi pago, o pedido vira pago.
 */
@Injectable()
export class ExpireUnpaidOrdersUseCase implements UseCase<Date | undefined, { cancelled: number; paid: number }> {
  private readonly logger = new Logger(ExpireUnpaidOrdersUseCase.name)

  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentRepository,
    private readonly gateway: PaymentGateway,
    private readonly lifecycle: OrderLifecycle,
  ) {}

  async execute(now = new Date()) {
    const result = { cancelled: 0, paid: 0 }
    const ids = await this.orders.findAwaitingPaymentBefore(new Date(now.getTime() - UNPAID_ORDER_TTL_MS), BATCH)
    for (const id of ids) {
      try {
        const outcome = await this.handle(id, now)
        if (outcome) result[outcome]++
      } catch (err) {
        // Um pedido com problema (ex.: gateway fora) não impede os outros
        this.logger.warn(`Falha ao verificar vencimento do pedido ${id}: ${(err as Error).message}`)
      }
    }
    if (result.cancelled || result.paid) this.logger.log(`Vencimento: ${result.cancelled} cancelado(s), ${result.paid} pago(s)`)
    return result
  }

  private async handle(orderId: string, now: Date): Promise<'cancelled' | 'paid' | null> {
    const order = await this.orders.findById(orderId)
    if (!order?.isAwaitingPayment) return null
    const payment = await this.payments.findLatestByOrder(orderId)

    const decision = expiryDecision(order, payment, now)
    if (decision === 'keep') return null

    if (decision === 'recheck' && payment) {
      if (payment.gatewayOrderId && payment.apply(await this.gateway.fetch(payment.gatewayOrderId))) {
        await this.payments.save(payment)
      }
      if (payment.status === PaymentStatus.APPROVED || payment.status === PaymentStatus.REFUNDED) {
        const synced = await syncOrder(order, payment, this.lifecycle, this.orders)
        return synced.isPaid ? 'paid' : synced.isCancelled ? 'cancelled' : null
      }
      // Ainda pendente/recusado no gateway depois do prazo: venceu
    }
    return (await this.lifecycle.cancel(orderId, CancelSource.VENCIMENTO, EXPIRED_REASON)) ? 'cancelled' : null
  }
}
