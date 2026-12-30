import { ValidationError } from '../../../shared/domain/domain-error'

export interface FulfillmentInvoice {
  /** Chave de acesso da NF-e (44 dígitos) */
  key: string
  number: string | null
  series: string | null
  pdfUrl: string | null
  issuedAt: Date | null
}

export interface FulfillmentShipment {
  carrier: string | null
  trackingCode: string | null
  trackingUrl: string | null
  shippedAt: Date | null
}

/** Dados de faturamento e envio informados pelo ERP. Blocos são cumulativos: o que não vier fica como estava. */
export interface OrderFulfillment {
  invoice: FulfillmentInvoice | null
  shipment: FulfillmentShipment | null
  deliveredAt: Date | null
}

export const EMPTY_FULFILLMENT: OrderFulfillment = { invoice: null, shipment: null, deliveredAt: null }

export interface FulfillmentUpdate {
  invoice?: Partial<FulfillmentInvoice> & { key: string }
  shipment?: Partial<FulfillmentShipment>
  /** null limpa a entrega informada */
  deliveredAt?: Date | null
}

/** Aplica o que o ERP mandou sobre o que já existe. */
export function mergeFulfillment(current: OrderFulfillment, update: FulfillmentUpdate): OrderFulfillment {
  const next: OrderFulfillment = { ...current }
  if (update.invoice) {
    const key = update.invoice.key.replace(/\s+/g, '')
    if (!/^\d{44}$/.test(key)) throw new ValidationError({ 'invoice.key': 'A chave da nota fiscal tem 44 dígitos' })
    next.invoice = {
      number: null,
      series: null,
      pdfUrl: null,
      issuedAt: null,
      ...current.invoice,
      ...definedOnly(update.invoice),
      key,
    }
  }
  if (update.shipment) {
    next.shipment = {
      carrier: null,
      trackingCode: null,
      trackingUrl: null,
      shippedAt: null,
      ...current.shipment,
      ...definedOnly(update.shipment),
    }
  }
  if (update.deliveredAt !== undefined) next.deliveredAt = update.deliveredAt
  return next
}

function definedOnly<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>
}

export abstract class FulfillmentRepository {
  abstract get(orderId: string): Promise<OrderFulfillment | null>
  abstract save(orderId: string, fulfillment: OrderFulfillment): Promise<void>
}
