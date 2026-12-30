/** Eventos enviados ao ERP integrado (webhooks de saída). */
export const INTEGRATION_EVENT_TYPES = [
  'order.created',
  'order.paid',
  'order.cancelled',
  'order.updated',
  'product.created',
  'product.updated',
  'product.deleted',
  'stock.changed',
  'ping',
] as const

export type IntegrationEventType = (typeof INTEGRATION_EVENT_TYPES)[number]

/** Assunto do evento: o pedido ou o produto cujo estado completo vai no corpo */
export function subjectKindOf(type: IntegrationEventType): 'order' | 'product' | 'none' {
  if (type.startsWith('order.')) return 'order'
  if (type === 'ping') return 'none'
  return 'product'
}

/**
 * Porta da fila de saída (outbox). `publish` grava o evento na transação em andamento, se houver,
 * para o evento só existir se a mudança for confirmada. Sem webhook cadastrado, não grava nada.
 */
export abstract class IntegrationEvents {
  abstract publish(type: IntegrationEventType, subjectId: string): Promise<void>
}
