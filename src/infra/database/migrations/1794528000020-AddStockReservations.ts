import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * A venda passa a mexer no estoque:
 * - products.reserved: peças separadas para pedidos aguardando pagamento (disponível = stock − reserved);
 * - stock_reservations: o que cada pedido separou/baixou, por produto. O status de cada linha só muda uma vez,
 *   o que torna reserva, baixa e devolução idempotentes (webhook repetido não baixa duas vezes);
 * - stock_movements: novos tipos (reserva, liberacao, venda, devolucao, ajuste) e o pedido que causou o movimento;
 * - orders: quando foi pago/cancelado, por quem e por quê.
 * Pedidos anteriores não ganham reserva: o controle vale a partir deste deploy.
 */
export class AddStockReservations1794528000020 implements MigrationInterface {
  name = 'AddStockReservations1794528000020'

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "products" ADD COLUMN "reserved" integer NOT NULL DEFAULT 0`)
    await q.query(`ALTER TABLE "products" ADD CONSTRAINT "products_reserved_check" CHECK ("reserved" >= 0)`)

    await q.query(`
      CREATE TABLE "stock_reservations" (
        "order_id"   uuid NOT NULL REFERENCES "orders" ("id") ON DELETE CASCADE,
        "product_id" uuid NOT NULL REFERENCES "products" ("id"),
        "quantity"   integer NOT NULL,
        "status"     varchar(12) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("order_id", "product_id"),
        CONSTRAINT "stock_reservations_quantity_check" CHECK ("quantity" >= 0),
        CONSTRAINT "stock_reservations_status_check" CHECK ("status" IN ('ativa', 'baixada', 'liberada', 'devolvida'))
      )
    `)
    await q.query(`CREATE INDEX "stock_reservations_product_idx" ON "stock_reservations" ("product_id") WHERE "status" = 'ativa'`)

    await q.query(`ALTER TABLE "stock_movements" ALTER COLUMN "type" TYPE varchar(12)`)
    await q.query(`ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_type_check"`)
    await q.query(
      `ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_type_check"
       CHECK ("type" IN ('entrada', 'saida', 'reserva', 'liberacao', 'venda', 'devolucao', 'ajuste'))`,
    )
    await q.query(`ALTER TABLE "stock_movements" ADD COLUMN "order_id" uuid`)
    await q.query(`CREATE INDEX "stock_movements_order_idx" ON "stock_movements" ("order_id") WHERE "order_id" IS NOT NULL`)

    await q.query(`ALTER TABLE "orders" ADD COLUMN "paid_at" timestamptz`)
    await q.query(`ALTER TABLE "orders" ADD COLUMN "cancelled_at" timestamptz`)
    await q.query(`ALTER TABLE "orders" ADD COLUMN "cancel_source" varchar(20)`)
    await q.query(`ALTER TABLE "orders" ADD COLUMN "cancel_reason" varchar(300)`)
    // Histórico: data do pagamento aprovado mais recente; cancelados antigos vieram de estorno
    await q.query(`
      UPDATE "orders" o SET "paid_at" = p."updated_at"
      FROM (
        SELECT DISTINCT ON ("order_id") "order_id", "updated_at" FROM "payments"
        WHERE "status" IN ('approved', 'refunded') ORDER BY "order_id", "updated_at" DESC
      ) p
      WHERE p."order_id" = o."id" AND o."status" IN ('pago', 'cancelado')
    `)
    await q.query(`UPDATE "orders" SET "paid_at" = "updated_at" WHERE "status" = 'pago' AND "paid_at" IS NULL`)
    await q.query(`UPDATE "orders" SET "cancelled_at" = "updated_at", "cancel_source" = 'pagamento' WHERE "status" = 'cancelado'`)
    // Pedidos aguardando pagamento que vão vencer (job de vencimento)
    await q.query(`CREATE INDEX "orders_awaiting_idx" ON "orders" ("created_at") WHERE "status" = 'aguardando_pagamento'`)
    await q.query(`CREATE INDEX "orders_updated_idx" ON "orders" ("updated_at", "id")`)
    await q.query(`CREATE INDEX "products_updated_idx" ON "products" ("updated_at", "id")`)
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "products_updated_idx"`)
    await q.query(`DROP INDEX "orders_updated_idx"`)
    await q.query(`DROP INDEX "orders_awaiting_idx"`)
    await q.query(`ALTER TABLE "orders" DROP COLUMN "cancel_reason", DROP COLUMN "cancel_source", DROP COLUMN "cancelled_at", DROP COLUMN "paid_at"`)
    await q.query(`DROP INDEX "stock_movements_order_idx"`)
    await q.query(`ALTER TABLE "stock_movements" DROP COLUMN "order_id"`)
    // Tipos novos não cabem no formato antigo: viram entrada/saída
    await q.query(`UPDATE "stock_movements" SET "type" = 'saida' WHERE "type" IN ('venda', 'reserva')`)
    await q.query(`UPDATE "stock_movements" SET "type" = 'entrada' WHERE "type" IN ('devolucao', 'liberacao', 'ajuste')`)
    await q.query(`ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_type_check"`)
    await q.query(`ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_type_check" CHECK ("type" IN ('entrada', 'saida'))`)
    await q.query(`ALTER TABLE "stock_movements" ALTER COLUMN "type" TYPE varchar(10)`)
    await q.query(`DROP TABLE "stock_reservations"`)
    await q.query(`ALTER TABLE "products" DROP CONSTRAINT "products_reserved_check"`)
    await q.query(`ALTER TABLE "products" DROP COLUMN "reserved"`)
  }
}
