import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Avaliação do pedido (após a entrega): estrelas + comentário curto.
 * Nasce "pendente"; só "aprovada" aparece no anúncio do produto.
 */
export class CreateOrderReviews1794528000017 implements MigrationInterface {
  name = 'CreateOrderReviews1794528000017'

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "order_reviews" (
        "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "order_id"     uuid NOT NULL REFERENCES "orders" ("id") ON DELETE CASCADE,
        "rating"       smallint NOT NULL,
        "comment"      varchar(400),
        "status"       varchar(20) NOT NULL DEFAULT 'pendente',
        "moderated_at" timestamptz,
        "created_at"   timestamptz NOT NULL DEFAULT now(),
        "updated_at"   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "order_reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
        CONSTRAINT "order_reviews_status_check" CHECK ("status" IN ('pendente', 'aprovada', 'recusada'))
      )
    `)
    // Uma avaliação por pedido
    await q.query(`CREATE UNIQUE INDEX "order_reviews_order_key" ON "order_reviews" ("order_id")`)
    await q.query(`CREATE INDEX "order_reviews_status_idx" ON "order_reviews" ("status", "created_at" DESC)`)
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "order_reviews"`)
  }
}
