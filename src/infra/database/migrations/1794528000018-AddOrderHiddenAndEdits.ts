import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Fila de pedidos do dashboard:
 * - "Ocultar" (ex.: pedido de teste) tira o pedido da fila principal e dos indicadores sem marcá-lo como entregue;
 * - registra quando os itens foram trocados no dashboard (cor/produto a pedido da cliente).
 */
export class AddOrderHiddenAndEdits1794528000018 implements MigrationInterface {
  name = 'AddOrderHiddenAndEdits1794528000018'

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "orders" ADD COLUMN "hidden_at" timestamptz`)
    await q.query(`ALTER TABLE "orders" ADD COLUMN "items_edited_at" timestamptz`)
    // Fila principal = nem entregue nem oculto, mais recentes primeiro
    await q.query(
      `CREATE INDEX IF NOT EXISTS "orders_active_queue_idx" ON "orders" ("created_at" DESC) WHERE "delivered_at" IS NULL AND "hidden_at" IS NULL`,
    )
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "orders_active_queue_idx"`)
    await q.query(`ALTER TABLE "orders" DROP COLUMN "items_edited_at"`)
    await q.query(`ALTER TABLE "orders" DROP COLUMN "hidden_at"`)
  }
}
