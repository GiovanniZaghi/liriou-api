import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import type { ShippingAddress } from '../../cart/domain/checkout-data'
import { CancelSource, OrderStatus, type OrderKitContent, type OrderShipping } from '../domain/order'

@Entity({ name: 'orders' })
export class OrderOrmEntity {
  @PrimaryColumn('uuid')
  id: string

  @Column({ type: 'integer' })
  number: number

  @Column({ type: 'varchar', length: 30 })
  status: OrderStatus

  @Column({ type: 'varchar', length: 120, name: 'customer_name' })
  customerName: string

  @Column({ type: 'varchar', length: 254, name: 'customer_email' })
  customerEmail: string

  @Column({ type: 'char', length: 11, name: 'customer_cpf' })
  customerCpf: string

  @Column({ type: 'varchar', length: 11, name: 'customer_phone' })
  customerPhone: string

  /** AAAA-MM-DD (o driver devolve a coluna date como texto) */
  @Column({ type: 'date', name: 'customer_birth_date', nullable: true })
  customerBirthDate: string | null

  @Column({ type: 'jsonb', name: 'shipping_address' })
  shippingAddress: ShippingAddress

  @Column({ type: 'varchar', length: 40, name: 'shipping_option_id' })
  shippingOptionId: string

  @Column({ type: 'varchar', length: 120, name: 'shipping_option_label' })
  shippingOptionLabel: string

  /** Transportadora, serviço, prazo e preço cotado (null em pedidos do frete fixo antigo) */
  @Column({ type: 'jsonb', name: 'shipping_details', nullable: true })
  shippingDetails: Omit<OrderShipping, 'id' | 'label'> | null

  @Column({ type: 'varchar', length: 40, name: 'coupon_code', nullable: true })
  couponCode: string | null

  @Column({ type: 'boolean', name: 'gift_wrap', default: false })
  giftWrap: boolean

  @Column({ type: 'integer', name: 'subtotal_cents' })
  subtotalCents: number

  @Column({ type: 'integer', name: 'discount_cents' })
  discountCents: number

  @Column({ type: 'integer', name: 'shipping_cents' })
  shippingCents: number

  @Column({ type: 'integer', name: 'total_cents' })
  totalCents: number

  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true })
  deliveredAt: Date | null

  @Column({ type: 'timestamptz', name: 'hidden_at', nullable: true })
  hiddenAt: Date | null

  @Column({ type: 'timestamptz', name: 'items_edited_at', nullable: true })
  itemsEditedAt: Date | null

  @Column({ type: 'timestamptz', name: 'paid_at', nullable: true })
  paidAt: Date | null

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null

  @Column({ type: 'varchar', length: 20, name: 'cancel_source', nullable: true })
  cancelSource: CancelSource | null

  @Column({ type: 'varchar', length: 300, name: 'cancel_reason', nullable: true })
  cancelReason: string | null

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date
}

@Entity({ name: 'order_items' })
export class OrderItemOrmEntity {
  @PrimaryColumn({ type: 'uuid', name: 'order_id' })
  orderId: string

  @PrimaryColumn({ type: 'varchar', length: 120, name: 'line_key' })
  lineKey: string

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string

  /** Conteúdo de 1 kit na compra (null = item comum) */
  @Column({ type: 'jsonb', name: 'kit_contents', nullable: true })
  kitContents: OrderKitContent[] | null

  @Column({ type: 'varchar', length: 160, name: 'product_name' })
  productName: string

  @Column({ type: 'varchar', length: 60 })
  sku: string

  @Column({ type: 'text', name: 'image_url' })
  imageUrl: string

  @Column({ type: 'integer', name: 'unit_price_cents' })
  unitPriceCents: number

  @Column({ type: 'integer' })
  quantity: number
}
