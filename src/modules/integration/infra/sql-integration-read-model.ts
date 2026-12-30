import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import type { Env } from '../../../config/env'
import { centsToDecimal } from '../../../shared/domain/money'
import { currentManager } from '../../../shared/infra/persistence/transaction-context'
import { normalizePublicApiUrl } from '../../../shared/infra/public-api-url'
import { buildableKits, KitComposition } from '../../products/domain/kit-composition'
import {
  IntegrationReadModel,
  type IntegrationFulfillmentView,
  type IntegrationKitComponent,
  type IntegrationOrderView,
  type IntegrationProductView,
  type ListQuery,
  type Page,
} from '../application/read-model'

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null)
const API_IMAGE = /^https?:\/\/[^/]+\/api\/v1\/images\/([0-9a-f-]{36})$/i

interface ProductRow {
  id: string
  sku: string
  name: string
  description: string
  price_cents: number
  compare_at_price_cents: number | null
  is_active: boolean
  color_name: string | null
  color_hex: string | null
  image_url: string
  gallery: string[] | null
  stock: number
  reserved: number
  weight_grams: number
  length_cm: number
  width_cm: number
  height_cm: number
  group_id: string | null
  group_name: string | null
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
}

interface ComponentRow {
  id: string
  kit_id: string
  quantity: number
  product_id: string | null
  group_id: string | null
  group_name: string | null
}

interface StockRow {
  id: string
  sku: string
  stock: number
  reserved: number
  is_active: boolean
  group_id: string | null
  deleted_at: Date | null
}

/**
 * Leitura no formato do contrato v1. Consulta as tabelas direto (lado de leitura), sem passar pelos agregados.
 * Tudo dentro da transação em andamento, se houver (o corpo do webhook vê o estado que acabou de ser gravado).
 */
@Injectable()
export class SqlIntegrationReadModel extends IntegrationReadModel {
  private readonly publicApi: string | null

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService<Env, true>,
  ) {
    super()
    this.publicApi = normalizePublicApiUrl(config.get('PUBLIC_API_URL', { infer: true }))
  }

  private q<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return currentManager(this.dataSource).query(sql, params)
  }

  // ───────────── Produtos ─────────────

  async listProducts({ page, limit, updatedSince }: ListQuery): Promise<Page<IntegrationProductView>> {
    const where = `($1::timestamptz IS NULL OR p.updated_at >= $1)`
    const [rows, [{ total }]] = await Promise.all([
      this.q<ProductRow>(
        `${PRODUCT_SELECT} WHERE ${where} ORDER BY p.updated_at ASC, p.id ASC LIMIT $2 OFFSET $3`,
        [updatedSince ?? null, limit, (page - 1) * limit],
      ),
      this.q<{ total: string }>(`SELECT count(*) AS total FROM products p WHERE ${where}`, [updatedSince ?? null]),
    ])
    return { data: await this.presentProducts(rows), page, limit, total: Number(total) }
  }

  async productBySku(sku: string) {
    const rows = await this.q<ProductRow>(`${PRODUCT_SELECT} WHERE p.sku = $1 AND p.deleted_at IS NULL`, [sku.trim().toUpperCase()])
    return (await this.presentProducts(rows))[0] ?? null
  }

  async productById(id: string) {
    const rows = await this.q<ProductRow>(`${PRODUCT_SELECT} WHERE p.id = $1`, [id])
    return (await this.presentProducts(rows))[0] ?? null
  }

  private async presentProducts(rows: ProductRow[]): Promise<IntegrationProductView[]> {
    if (!rows.length) return []
    const components = await this.q<ComponentRow>(
      `SELECT kc.id, kc.kit_id, kc.quantity, kc.product_id, kc.group_id, g.name AS group_name
       FROM kit_components kc LEFT JOIN product_groups g ON g.id = kc.group_id
       WHERE kc.kit_id = ANY($1::uuid[]) ORDER BY kc.kit_id, kc.position`,
      [rows.map((r) => r.id)],
    )
    // Peças fixas e cores possíveis das partes "a cliente escolhe"
    const pieceIds = [...new Set(components.flatMap((c) => (c.product_id ? [c.product_id] : [])))]
    const groupIds = [...new Set(components.flatMap((c) => (c.group_id ? [c.group_id] : [])))]
    const pieces = pieceIds.length || groupIds.length
      ? await this.q<StockRow>(
          `SELECT id, sku, stock, reserved, is_active, group_id, deleted_at FROM products
           WHERE id = ANY($1::uuid[]) OR (group_id = ANY($2::uuid[]) AND deleted_at IS NULL)
           ORDER BY sort_order, created_at`,
          [pieceIds, groupIds],
        )
      : []
    const pieceById = new Map(pieces.map((p) => [p.id, p]))
    const optionsOf = (groupId: string) => pieces.filter((p) => p.group_id === groupId && p.is_active && !p.deleted_at)
    const byKit = new Map<string, ComponentRow[]>()
    for (const c of components) byKit.set(c.kit_id, [...(byKit.get(c.kit_id) ?? []), c])

    return rows.map((r) => {
      const parts = byKit.get(r.id) ?? []
      const isKit = parts.length > 0
      let stock = { onHand: r.stock, reserved: r.reserved, available: Math.max(0, r.stock - r.reserved) }
      let kitComponents: IntegrationKitComponent[] = []
      if (isKit) {
        const composition = KitComposition.restore(
          r.id,
          parts.map((c) => ({ id: c.id, quantity: c.quantity, productId: c.product_id, groupId: c.group_id })),
        )
        const usable = (p: StockRow | undefined) => p && !p.deleted_at
        const onHand = buildableKits(composition, (id) => (usable(pieceById.get(id)) ? pieceById.get(id)!.stock : 0), (g) => optionsOf(g).map((p) => p.id))
        const available = buildableKits(
          composition,
          (id) => {
            const p = pieceById.get(id)
            return usable(p) && p!.is_active ? Math.max(0, p!.stock - p!.reserved) : 0
          },
          (g) => optionsOf(g).map((p) => p.id),
        )
        // Kit não tem saldo próprio: é quantos kits dá para montar com as peças
        stock = { onHand, reserved: Math.max(0, onHand - available), available }
        kitComponents = parts.map((c) =>
          c.product_id
            ? { sku: pieceById.get(c.product_id)?.sku ?? null, quantity: c.quantity }
            : {
                sku: null,
                quantity: c.quantity,
                group: { id: c.group_id!, name: c.group_name ?? '' },
                options: optionsOf(c.group_id!).map((p) => p.sku),
              },
        )
      }
      const images = [...new Set([r.image_url, ...(r.gallery ?? [])].filter(Boolean))].map((url, i) => ({
        url: this.imageUrl(url),
        position: i + 1,
      }))
      return {
        id: r.id,
        sku: r.sku,
        name: r.name,
        description: r.description,
        price: centsToDecimal(r.price_cents),
        compareAtPrice: r.compare_at_price_cents ? centsToDecimal(r.compare_at_price_cents) : null,
        active: r.is_active,
        color: r.color_name || r.color_hex ? { name: r.color_name, hex: r.color_hex } : null,
        group: r.group_id ? { id: r.group_id, name: r.group_name ?? '' } : null,
        images,
        weightGrams: r.weight_grams,
        dimensionsCm: { length: r.length_cm, width: r.width_cm, height: r.height_cm },
        stock,
        isKit,
        kitComponents,
        createdAt: iso(r.created_at)!,
        updatedAt: iso(r.updated_at)!,
        deletedAt: iso(r.deleted_at),
      }
    })
  }

  /** Fotos enviadas pelo painel guardam o domínio da API do dia do upload: entrega com o endereço atual */
  private imageUrl(url: string) {
    const id = this.publicApi ? API_IMAGE.exec(url)?.[1] : undefined
    return id ? `${this.publicApi}/images/${id}` : url
  }

  // ───────────── Pedidos ─────────────

  async listOrders({ page, limit, updatedSince, status }: ListQuery): Promise<Page<IntegrationOrderView>> {
    const where = `($1::timestamptz IS NULL OR ${ORDER_UPDATED} >= $1) AND ($2::text IS NULL OR o.status = $2)`
    const params = [updatedSince ?? null, status ?? null]
    const [rows, [{ total }]] = await Promise.all([
      this.q<OrderRow>(`${ORDER_SELECT} WHERE ${where} ORDER BY updated_at_v ASC, o.id ASC LIMIT $3 OFFSET $4`, [
        ...params,
        limit,
        (page - 1) * limit,
      ]),
      this.q<{ total: string }>(`SELECT count(*) AS total FROM orders o ${ORDER_JOINS} WHERE ${where}`, params),
    ])
    return { data: await this.presentOrders(rows), page, limit, total: Number(total) }
  }

  async orderById(id: string) {
    const rows = await this.q<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1`, [id])
    return (await this.presentOrders(rows))[0] ?? null
  }

  private async presentOrders(rows: OrderRow[]): Promise<IntegrationOrderView[]> {
    if (!rows.length) return []
    const items = await this.q<ItemRow>(
      `SELECT order_id, line_key, product_id, product_name, sku, unit_price_cents, quantity, kit_contents
       FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY order_id, product_name`,
      [rows.map((r) => r.id)],
    )
    const pieceIds = [...new Set(items.flatMap((i) => (i.kit_contents ?? []).map((c) => c.productId)))]
    const skus = pieceIds.length
      ? new Map(
          (await this.q<{ id: string; sku: string }>(`SELECT id, sku FROM products WHERE id = ANY($1::uuid[])`, [pieceIds])).map((p) => [
            p.id,
            p.sku,
          ]),
        )
      : new Map<string, string>()

    return rows.map((o) => {
      const lines = items.filter((i) => i.order_id === o.id)
      const a = o.shipping_address
      const fulfillment: IntegrationFulfillmentView | null =
        o.f_invoice || o.f_shipment || o.delivered_at || o.f_delivered_at
          ? {
              invoice: o.f_invoice ? { number: null, series: null, pdfUrl: null, issuedAt: null, ...o.f_invoice } : null,
              shipment: o.f_shipment ? { carrier: null, trackingCode: null, trackingUrl: null, shippedAt: null, ...o.f_shipment } : null,
              deliveredAt: iso(o.delivered_at ?? o.f_delivered_at),
            }
          : null
      return {
        id: o.id,
        number: String(o.number),
        status: o.status,
        createdAt: iso(o.created_at)!,
        paidAt: iso(o.paid_at),
        cancelledAt: iso(o.cancelled_at),
        updatedAt: iso(o.updated_at_v)!,
        cancellation: o.cancelled_at ? { source: o.cancel_source ?? 'pagamento', reason: o.cancel_reason } : null,
        customer: { name: o.customer_name, document: o.customer_cpf, email: o.customer_email, phone: o.customer_phone },
        shippingAddress: {
          zipCode: a.cep,
          street: a.street,
          number: a.number,
          complement: a.complement ?? '',
          district: a.district,
          city: a.city,
          state: a.state,
        },
        items: lines.map((i) => ({
          sku: i.sku,
          name: i.product_name,
          quantity: i.quantity,
          unitPrice: centsToDecimal(i.unit_price_cents),
          total: centsToDecimal(i.unit_price_cents * i.quantity),
          isKit: Boolean(i.kit_contents?.length),
          kitComponents: (i.kit_contents ?? []).map((c) => ({ sku: skus.get(c.productId) ?? null, name: c.name, quantity: c.quantity })),
        })),
        subtotal: centsToDecimal(o.subtotal_cents),
        discount: centsToDecimal(o.discount_cents),
        coupon: o.coupon_code ? { code: o.coupon_code } : null,
        shipping: {
          price: centsToDecimal(o.shipping_cents),
          service: o.shipping_details?.service || o.shipping_option_label || null,
          carrier: o.shipping_details?.carrier || o.f_shipment?.carrier || null,
          trackingCode: o.s_tracking_number ?? o.f_shipment?.trackingCode ?? null,
          labelUrl: o.s_label_url,
        },
        total: centsToDecimal(o.total_cents),
        payment: o.p_method
          ? {
              provider: 'mercadopago',
              method: o.p_method,
              status: o.p_status!,
              externalId: o.p_gateway_order_id,
              // A loja não recebe a tarifa do Mercado Pago na resposta do pagamento
              fee: null,
              installments: Number(o.p_installments),
            }
          : null,
        fulfillment,
      }
    })
  }
}

const PRODUCT_SELECT = `
  SELECT p.id, p.sku, p.name, p.description, p.price_cents, p.compare_at_price_cents, p.is_active, p.color_name,
         p.color_hex, p.image_url, p.gallery, p.stock, p.reserved, p.weight_grams, p.length_cm, p.width_cm, p.height_cm,
         p.group_id, g.name AS group_name, p.created_at, p.updated_at, p.deleted_at
  FROM products p LEFT JOIN product_groups g ON g.id = p.group_id`

/** Pedido "mudou" também quando ganha etiqueta/rastreio ou dados do ERP */
const ORDER_UPDATED = `GREATEST(o.updated_at, COALESCE(s.updated_at, o.updated_at), COALESCE(f.updated_at, o.updated_at))`

const ORDER_JOINS = `
  LEFT JOIN LATERAL (
    SELECT method, status, gateway_order_id, installments FROM payments
    WHERE order_id = o.id ORDER BY (status = 'approved') DESC, created_at DESC LIMIT 1
  ) pay ON true
  LEFT JOIN LATERAL (
    SELECT tracking_number, label_url, updated_at FROM shipments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
  ) s ON true
  LEFT JOIN order_fulfillments f ON f.order_id = o.id`

const ORDER_SELECT = `
  SELECT o.id, o.number, o.status, o.customer_name, o.customer_email, o.customer_cpf, o.customer_phone, o.shipping_address,
         o.shipping_option_label, o.shipping_details, o.coupon_code, o.subtotal_cents, o.discount_cents, o.shipping_cents,
         o.total_cents, o.delivered_at, o.paid_at, o.cancelled_at, o.cancel_source, o.cancel_reason, o.created_at,
         ${ORDER_UPDATED} AS updated_at_v,
         pay.method AS p_method, pay.status AS p_status, pay.gateway_order_id AS p_gateway_order_id, pay.installments AS p_installments,
         s.tracking_number AS s_tracking_number, s.label_url AS s_label_url,
         f.invoice AS f_invoice, f.shipment AS f_shipment, f.delivered_at AS f_delivered_at
  FROM orders o ${ORDER_JOINS}`

interface OrderRow {
  id: string
  number: number
  status: string
  customer_name: string
  customer_email: string
  customer_cpf: string
  customer_phone: string
  shipping_address: { cep: string; street: string; number: string; complement: string | null; district: string; city: string; state: string }
  shipping_option_label: string
  shipping_details: { service?: string | null; carrier?: string | null } | null
  coupon_code: string | null
  subtotal_cents: number
  discount_cents: number
  shipping_cents: number
  total_cents: number
  delivered_at: Date | null
  paid_at: Date | null
  cancelled_at: Date | null
  cancel_source: string | null
  cancel_reason: string | null
  created_at: Date
  updated_at_v: Date
  p_method: string | null
  p_status: string | null
  p_gateway_order_id: string | null
  p_installments: number | null
  s_tracking_number: string | null
  s_label_url: string | null
  /** jsonb gravado pelo ERP: campos não informados podem faltar */
  f_invoice: (Partial<NonNullable<IntegrationFulfillmentView['invoice']>> & { key: string }) | null
  f_shipment: Partial<NonNullable<IntegrationFulfillmentView['shipment']>> | null
  f_delivered_at: Date | null
}

interface ItemRow {
  order_id: string
  line_key: string
  product_id: string
  product_name: string
  sku: string
  unit_price_cents: number
  quantity: number
  kit_contents: { productId: string; name: string; quantity: number }[] | null
}
