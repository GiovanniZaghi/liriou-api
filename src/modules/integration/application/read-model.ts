/**
 * Formato público da API de integração v1 (contrato com o ERP). Valores em reais como string com 2 casas,
 * datas ISO 8601 UTC, pesos em gramas e medidas em cm. Mudar um campo aqui quebra quem integra: só adicione.
 */
export interface IntegrationProductView {
  id: string
  sku: string
  name: string
  description: string
  price: string
  compareAtPrice: string | null
  active: boolean
  color: { name: string | null; hex: string | null } | null
  group: { id: string; name: string } | null
  images: { url: string; position: number }[]
  weightGrams: number
  dimensionsCm: { length: number; width: number; height: number }
  stock: { onHand: number; reserved: number; available: number }
  isKit: boolean
  kitComponents: IntegrationKitComponent[]
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * Peça do kit. Fixa: `sku` da peça. Parte em que a cliente escolhe a cor: `sku` null, com o modelo e os SKUs
 * das cores possíveis em `options`.
 */
export interface IntegrationKitComponent {
  sku: string | null
  quantity: number
  group?: { id: string; name: string }
  options?: string[]
}

export interface IntegrationOrderView {
  id: string
  number: string
  status: string
  createdAt: string
  paidAt: string | null
  cancelledAt: string | null
  updatedAt: string
  cancellation: { source: string; reason: string | null } | null
  customer: { name: string; document: string; email: string; phone: string }
  shippingAddress: {
    zipCode: string
    street: string
    number: string
    complement: string
    district: string
    city: string
    state: string
  }
  items: {
    sku: string
    name: string
    quantity: number
    unitPrice: string
    total: string
    isKit: boolean
    kitComponents: { sku: string | null; name: string; quantity: number }[]
  }[]
  subtotal: string
  discount: string
  coupon: { code: string } | null
  shipping: {
    price: string
    service: string | null
    carrier: string | null
    trackingCode: string | null
    labelUrl: string | null
  }
  total: string
  payment: {
    provider: 'mercadopago'
    method: string
    status: string
    externalId: string | null
    fee: string | null
    installments: number
  } | null
  fulfillment: IntegrationFulfillmentView | null
}

export interface IntegrationFulfillmentView {
  invoice: { key: string; number: string | null; series: string | null; pdfUrl: string | null; issuedAt: string | null } | null
  shipment: { carrier: string | null; trackingCode: string | null; trackingUrl: string | null; shippedAt: string | null } | null
  deliveredAt: string | null
}

export interface ListQuery {
  page: number
  limit: number
  updatedSince?: Date
  status?: string
}

export interface Page<T> {
  data: T[]
  page: number
  limit: number
  total: number
}

/** Leitura no formato do contrato (SQL direto, sem passar pelos agregados) */
export abstract class IntegrationReadModel {
  abstract listProducts(query: ListQuery): Promise<Page<IntegrationProductView>>
  /** Produto ativo (não excluído) pelo SKU */
  abstract productBySku(sku: string): Promise<IntegrationProductView | null>
  /** Inclui excluídos (para o evento product.deleted) */
  abstract productById(id: string): Promise<IntegrationProductView | null>
  abstract listOrders(query: ListQuery): Promise<Page<IntegrationOrderView>>
  abstract orderById(id: string): Promise<IntegrationOrderView | null>
}
