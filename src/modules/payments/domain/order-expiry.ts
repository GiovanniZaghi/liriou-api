import { PaymentMethod, PaymentStatus, type Payment } from './payment'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Pedido sem nenhuma tentativa de pagamento (ou com a última recusada) segura as peças por este tempo */
export const UNPAID_ORDER_TTL_MS = HOUR

/** Folga depois do vencimento do Pix/boleto: o boleto pago no último dia leva até 3 dias úteis para compensar */
const GRACE_AFTER_EXPIRY: Record<PaymentMethod, number> = {
  [PaymentMethod.PIX]: 30 * MINUTE,
  [PaymentMethod.BOLETO]: 4 * DAY,
  [PaymentMethod.CREDIT_CARD]: 0,
}

/** Prazo quando o gateway não informou vencimento (ex.: cartão em análise) */
const FALLBACK_DEADLINE: Record<PaymentMethod, number> = {
  [PaymentMethod.PIX]: DAY,
  [PaymentMethod.BOLETO]: 7 * DAY,
  [PaymentMethod.CREDIT_CARD]: 3 * DAY,
}

/**
 * O que fazer com um pedido aguardando pagamento:
 * - keep: ainda dá para pagar;
 * - cancel: venceu, libera as peças;
 * - recheck: pelo nosso relógio venceu, mas o gateway pode ter aprovado sem avisar: consultar antes de cancelar.
 */
export type ExpiryDecision = 'keep' | 'cancel' | 'recheck'

export function expiryDecision(order: { createdAt: Date }, payment: Payment | null, now = new Date()): ExpiryDecision {
  const age = (since: Date) => now.getTime() - since.getTime()
  if (!payment) return age(order.createdAt) > UNPAID_ORDER_TTL_MS ? 'cancel' : 'keep'

  switch (payment.status) {
    case PaymentStatus.APPROVED:
    case PaymentStatus.REFUNDED:
      // O webhook se perdeu: sincronizar resolve (paga ou cancela pelo estorno)
      return 'recheck'
    case PaymentStatus.REJECTED:
    case PaymentStatus.CANCELLED:
      // A cliente pode tentar de novo (outro cartão, Pix) dentro do prazo
      return age(payment.updatedAt) > UNPAID_ORDER_TTL_MS ? 'cancel' : 'keep'
    case PaymentStatus.PENDING: {
      const expiresAt = payment.instructions.expiresAt
      const deadline = expiresAt
        ? expiresAt.getTime() + GRACE_AFTER_EXPIRY[payment.method]
        : payment.createdAt.getTime() + FALLBACK_DEADLINE[payment.method]
      return now.getTime() > deadline ? 'recheck' : 'keep'
    }
  }
}
