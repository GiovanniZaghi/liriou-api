import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { ShippingAddress } from '../../cart/domain/checkout-data'
import type { TrackingEvent } from '../../shipping/domain/shipping-gateway'
import { isPickup } from '../../shipping/domain/pickup'
import {
  CustomerOrdersQuery,
  type CustomerOrderReview,
  type CustomerOrdersResult,
  type CustomerOrderView,
} from '../application/customer-orders.query'
import { fulfillmentStage } from '../domain/fulfillment'
import type { OrderStatus } from '../domain/order'

/** Quantos pedidos a área da cliente mostra */
const LIMIT = 20

interface Raw {
  id: string
  number: number
  status: OrderStatus
  customer_name: string
  shipping_option_id: string
  shipping_option_label: string
  delivery_days: string | null
  gift_wrap: boolean
  total_cents: number
  shipping_address: ShippingAddress
  delivered_at: Date | null
  created_at: Date
  shipment_status: string | null
  tracking_number: string | null
  tracking_url: string | null
  last_event: TrackingEvent | null
  items: CustomerOrderView['items'] | null
  review: (Omit<CustomerOrderReview, 'createdAt'> & { createdAt: string }) | null
}

/** A cor vem do cadastro atual do produto (o item do pedido guarda só o nome). */
const SELECT = `
  SELECT o.id, o.number, o.status, o.customer_name, o.shipping_option_id, o.shipping_option_label,
         o.shipping_details->>'deliveryDays' AS delivery_days, o.gift_wrap, o.total_cents,
         o.shipping_address, o.delivered_at, o.created_at,
         s.status AS shipment_status, s.tracking_number, s.tracking_url, s.last_event,
         (SELECT json_agg(json_build_object('name', i.product_name, 'quantity', i.quantity, 'image', i.image_url,
                                            'colorName', p.color_name, 'colorHex', p.color_hex,
                                            'kitContents', i.kit_contents)
                          ORDER BY i.product_name)
            FROM order_items i LEFT JOIN products p ON p.id = i.product_id
           WHERE i.order_id = o.id) AS items,
         (SELECT json_build_object('rating', r.rating, 'comment', r.comment, 'status', r.status, 'createdAt', r.created_at)
            FROM order_reviews r WHERE r.order_id = o.id) AS review
    FROM orders o
    LEFT JOIN shipments s ON s.order_id = o.id`

@Injectable()
export class SqlCustomerOrdersQuery extends CustomerOrdersQuery {
  constructor(@InjectDataSource() private readonly db: DataSource) {
    super()
  }

  async matchCredentials(cpf: string, email: string) {
    const [row]: { customer_name: string }[] = await this.db.query(
      `SELECT customer_name FROM orders
        WHERE customer_cpf = $1 AND lower(customer_email) = $2
        ORDER BY created_at DESC LIMIT 1`,
      [cpf, email],
    )
    return row ? { firstName: firstName(row.customer_name) } : null
  }

  async byCpf(cpf: string): Promise<CustomerOrdersResult> {
    const rows: Raw[] = await this.db.query(
      `${SELECT} WHERE o.customer_cpf = $1 ORDER BY o.created_at DESC LIMIT ${LIMIT}`,
      [cpf],
    )
    return { firstName: rows[0] ? firstName(rows[0].customer_name) : null, orders: rows.map(toView) }
  }

  async findOne(cpf: string, number: number) {
    const [row]: Raw[] = await this.db.query(`${SELECT} WHERE o.customer_cpf = $1 AND o.number = $2`, [cpf, number])
    return row ? toView(row) : null
  }
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]

function toView(r: Raw): CustomerOrderView {
  return {
    id: r.id,
    number: Number(r.number),
    status: r.status,
    stage: fulfillmentStage({
      status: r.status,
      deliveredAt: r.delivered_at,
      shipment: r.shipment_status
        ? { status: r.shipment_status, trackingNumber: r.tracking_number, lastEventDescription: r.last_event?.description ?? null }
        : null,
    }),
    totalCents: Number(r.total_cents),
    items: (r.items ?? []).map((i) => ({ ...i, quantity: Number(i.quantity) })),
    shipping: {
      label: r.shipping_option_label,
      pickup: isPickup(r.shipping_option_id),
      deliveryDays: r.delivery_days ? Number(r.delivery_days) : null,
    },
    tracking: r.shipment_status ? { number: r.tracking_number, url: r.tracking_url, lastEvent: r.last_event } : null,
    giftWrap: r.gift_wrap,
    address: r.shipping_address,
    review: r.review ? { ...r.review, rating: Number(r.review.rating), createdAt: new Date(r.review.createdAt) } : null,
    deliveredAt: r.delivered_at,
    createdAt: r.created_at,
  }
}
