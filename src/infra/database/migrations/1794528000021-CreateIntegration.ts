import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Integração com ERP (Synk e outros), API /integration/v1:
 * - integration_api_keys: chaves (só o hash SHA-256; a chave aparece uma vez, ao gerar);
 * - integration_settings: uma linha só, com estoque externo e o webhook (segredo criptografado);
 * - integration_idempotency_keys: respostas do PUT /stock por Idempotency-Key, por 24 h;
 * - integration_webhook_deliveries: fila de saída (outbox) gravada na mesma transação da mudança;
 * - order_fulfillments: nota fiscal, envio e entrega informados pelo ERP.
 */
export class CreateIntegration1794528000021 implements MigrationInterface {
  name = 'CreateIntegration1794528000021'

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "integration_api_keys" (
        "id"           uuid PRIMARY KEY,
        "name"         varchar(80) NOT NULL,
        "prefix"       varchar(20) NOT NULL,
        "key_hash"     char(64) NOT NULL,
        "permissions"  jsonb NOT NULL DEFAULT '["*"]'::jsonb,
        "last_used_at" timestamptz,
        "revoked_at"   timestamptz,
        "created_at"   timestamptz NOT NULL DEFAULT now()
      )
    `)
    await q.query(`CREATE UNIQUE INDEX "integration_api_keys_hash_key" ON "integration_api_keys" ("key_hash")`)

    await q.query(`
      CREATE TABLE "integration_settings" (
        "id"                       smallint PRIMARY KEY DEFAULT 1,
        "stock_managed_externally" boolean NOT NULL DEFAULT false,
        "webhook_url"              text,
        "webhook_secret_encrypted" text,
        "webhook_updated_at"       timestamptz,
        "updated_at"               timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "integration_settings_singleton" CHECK ("id" = 1)
      )
    `)
    await q.query(`INSERT INTO "integration_settings" ("id") VALUES (1)`)

    await q.query(`
      CREATE TABLE "integration_idempotency_keys" (
        "api_key_id"   uuid NOT NULL REFERENCES "integration_api_keys" ("id") ON DELETE CASCADE,
        "key"          varchar(100) NOT NULL,
        "request_hash" char(64) NOT NULL,
        "status_code"  smallint,
        "response"     text,
        "created_at"   timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("api_key_id", "key")
      )
    `)
    await q.query(`CREATE INDEX "integration_idempotency_created_idx" ON "integration_idempotency_keys" ("created_at")`)

    await q.query(`
      CREATE TABLE "integration_webhook_deliveries" (
        "id"               uuid PRIMARY KEY,
        "event"            varchar(40) NOT NULL,
        "subject_id"       uuid,
        "body"             text,
        "status"           varchar(12) NOT NULL,
        "attempts"         smallint NOT NULL DEFAULT 0,
        "next_attempt_at"  timestamptz,
        "locked_until"     timestamptz,
        "last_attempt_at"  timestamptz,
        "last_status_code" smallint,
        "last_error"       varchar(300),
        "delivered_at"     timestamptz,
        "created_at"       timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "integration_webhook_deliveries_status_check" CHECK ("status" IN ('pending', 'delivered', 'failed'))
      )
    `)
    await q.query(
      `CREATE INDEX "integration_deliveries_due_idx" ON "integration_webhook_deliveries" ("next_attempt_at") WHERE "status" = 'pending'`,
    )
    await q.query(`CREATE INDEX "integration_deliveries_created_idx" ON "integration_webhook_deliveries" ("created_at" DESC)`)

    await q.query(`
      CREATE TABLE "order_fulfillments" (
        "order_id"     uuid PRIMARY KEY REFERENCES "orders" ("id") ON DELETE CASCADE,
        "invoice"      jsonb,
        "shipment"     jsonb,
        "delivered_at" timestamptz,
        "created_at"   timestamptz NOT NULL DEFAULT now(),
        "updated_at"   timestamptz NOT NULL DEFAULT now()
      )
    `)
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "order_fulfillments"`)
    await q.query(`DROP TABLE "integration_webhook_deliveries"`)
    await q.query(`DROP TABLE "integration_idempotency_keys"`)
    await q.query(`DROP TABLE "integration_settings"`)
    await q.query(`DROP TABLE "integration_api_keys"`)
  }
}
