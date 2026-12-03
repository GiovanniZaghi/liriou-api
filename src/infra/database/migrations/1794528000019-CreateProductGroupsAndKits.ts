import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Vitrine por modelo + kits montados:
 * - product_groups: um modelo (ex.: "Rotineira") junta as cores, que continuam sendo produtos (estoque/preço/foto por cor);
 * - kit_components: o que vem em cada kit. Item fixo (produto) ou "a cliente escolhe a cor" (modelo);
 * - cart_items/order_items: uma linha passa a ser identificada por line_key (o mesmo kit com cores diferentes = linhas
 *   diferentes) e guarda as escolhas (sacola) ou a foto do conteúdo do kit no momento da compra (pedido).
 */
export class CreateProductGroupsAndKits1794528000019 implements MigrationInterface {
  name = 'CreateProductGroupsAndKits1794528000019'

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "product_groups" (
        "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "slug"       varchar(80) NOT NULL,
        "name"       varchar(80) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `)
    await q.query(`CREATE UNIQUE INDEX "product_groups_slug_key" ON "product_groups" ("slug")`)
    await q.query(`ALTER TABLE "products" ADD COLUMN "group_id" uuid REFERENCES "product_groups" ("id") ON DELETE SET NULL`)
    await q.query(`CREATE INDEX "products_group_id_idx" ON "products" ("group_id") WHERE "group_id" IS NOT NULL`)

    await q.query(`
      CREATE TABLE "kit_components" (
        "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "kit_id"     uuid NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
        "position"   smallint NOT NULL,
        "quantity"   smallint NOT NULL,
        "product_id" uuid REFERENCES "products" ("id") ON DELETE CASCADE,
        "group_id"   uuid REFERENCES "product_groups" ("id") ON DELETE CASCADE,
        CONSTRAINT "kit_components_quantity_check" CHECK ("quantity" BETWEEN 1 AND 10),
        CONSTRAINT "kit_components_target_check" CHECK (("product_id" IS NULL) <> ("group_id" IS NULL))
      )
    `)
    await q.query(`CREATE INDEX "kit_components_kit_idx" ON "kit_components" ("kit_id", "position")`)

    // Sacola: linha por line_key (= product_id para itens comuns, então as linhas atuais continuam iguais)
    await q.query(`ALTER TABLE "cart_items" ADD COLUMN "line_key" varchar(120)`)
    await q.query(`UPDATE "cart_items" SET "line_key" = "product_id"::text`)
    await q.query(`ALTER TABLE "cart_items" ALTER COLUMN "line_key" SET NOT NULL`)
    await q.query(`ALTER TABLE "cart_items" ADD COLUMN "selections" jsonb NOT NULL DEFAULT '[]'::jsonb`)
    await q.query(`ALTER TABLE "cart_items" DROP CONSTRAINT "cart_items_pkey"`)
    await q.query(`ALTER TABLE "cart_items" ADD PRIMARY KEY ("cart_id", "line_key")`)

    // Pedido: idem + conteúdo do kit congelado na compra (nome/cor de cada peça)
    await q.query(`ALTER TABLE "order_items" ADD COLUMN "line_key" varchar(120)`)
    await q.query(`UPDATE "order_items" SET "line_key" = "product_id"::text`)
    await q.query(`ALTER TABLE "order_items" ALTER COLUMN "line_key" SET NOT NULL`)
    await q.query(`ALTER TABLE "order_items" ADD COLUMN "kit_contents" jsonb`)
    await q.query(`ALTER TABLE "order_items" DROP CONSTRAINT "order_items_pkey"`)
    await q.query(`ALTER TABLE "order_items" ADD PRIMARY KEY ("order_id", "line_key")`)
  }

  async down(q: QueryRunner): Promise<void> {
    // Linhas de kit com cores escolhidas não cabem na chave antiga: ficam só as linhas comuns
    await q.query(`DELETE FROM "order_items" WHERE "line_key" <> "product_id"::text`)
    await q.query(`ALTER TABLE "order_items" DROP CONSTRAINT "order_items_pkey"`)
    await q.query(`ALTER TABLE "order_items" ADD PRIMARY KEY ("order_id", "product_id")`)
    await q.query(`ALTER TABLE "order_items" DROP COLUMN "kit_contents"`)
    await q.query(`ALTER TABLE "order_items" DROP COLUMN "line_key"`)

    await q.query(`DELETE FROM "cart_items" WHERE "line_key" <> "product_id"::text`)
    await q.query(`ALTER TABLE "cart_items" DROP CONSTRAINT "cart_items_pkey"`)
    await q.query(`ALTER TABLE "cart_items" ADD PRIMARY KEY ("cart_id", "product_id")`)
    await q.query(`ALTER TABLE "cart_items" DROP COLUMN "selections"`)
    await q.query(`ALTER TABLE "cart_items" DROP COLUMN "line_key"`)

    await q.query(`DROP TABLE "kit_components"`)
    await q.query(`DROP INDEX "products_group_id_idx"`)
    await q.query(`ALTER TABLE "products" DROP COLUMN "group_id"`)
    await q.query(`DROP TABLE "product_groups"`)
  }
}
