import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { currentManager } from '../../../shared/infra/persistence/transaction-context'
import { ApiKey } from '../domain/api-key'
import { EMPTY_FULFILLMENT, FulfillmentRepository, type OrderFulfillment } from '../domain/fulfillment'
import { DEFAULT_SETTINGS, type IntegrationSettings } from '../domain/integration-settings'
import {
  ApiKeyRepository,
  IdempotencyStore,
  IntegrationSettingsRepository,
  WebhookDeliveryRepository,
  type IdempotencyBegin,
} from '../domain/ports'
import { DeliveryStatus, WebhookDelivery } from '../domain/webhook-delivery'

/** Base: consultas dentro da transação em andamento, se houver (TransactionRunner) */
abstract class SqlRepository {
  constructor(@InjectDataSource() protected readonly dataSource: DataSource) {}

  protected query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return currentManager(this.dataSource).query(sql, params)
  }
}

interface ApiKeyRow {
  id: string
  name: string
  prefix: string
  key_hash: string
  permissions: string[]
  last_used_at: Date | null
  revoked_at: Date | null
  created_at: Date
}

const toApiKey = (r: ApiKeyRow) =>
  ApiKey.restore({
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    keyHash: r.key_hash,
    permissions: r.permissions ?? [],
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
    createdAt: r.created_at,
  })

@Injectable()
export class SqlApiKeyRepository extends SqlRepository implements ApiKeyRepository {
  async save(key: ApiKey) {
    const k = key.toSnapshot()
    await this.query(
      `INSERT INTO integration_api_keys (id, name, prefix, key_hash, permissions, last_used_at, revoked_at, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, revoked_at = EXCLUDED.revoked_at`,
      [k.id, k.name, k.prefix, k.keyHash, JSON.stringify(k.permissions), k.lastUsedAt, k.revokedAt, k.createdAt],
    )
  }

  async findById(id: string) {
    const [row] = await this.query<ApiKeyRow>(`SELECT * FROM integration_api_keys WHERE id = $1`, [id])
    return row ? toApiKey(row) : null
  }

  async findByHash(keyHash: string) {
    const [row] = await this.query<ApiKeyRow>(`SELECT * FROM integration_api_keys WHERE key_hash = $1`, [keyHash])
    return row ? toApiKey(row) : null
  }

  async list() {
    const rows = await this.query<ApiKeyRow>(`SELECT * FROM integration_api_keys ORDER BY revoked_at IS NOT NULL, created_at DESC`)
    return rows.map(toApiKey)
  }

  async touchLastUsed(id: string, at: Date) {
    // No máximo uma escrita por minuto por chave: o ERP pode fazer muitas chamadas seguidas
    await this.query(
      `UPDATE integration_api_keys SET last_used_at = $2
       WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < $2::timestamptz - interval '1 minute')`,
      [id, at],
    )
  }
}

@Injectable()
export class SqlIntegrationSettingsRepository extends SqlRepository implements IntegrationSettingsRepository {
  async get(): Promise<IntegrationSettings> {
    const [row] = await this.query<{
      stock_managed_externally: boolean
      webhook_url: string | null
      webhook_secret_encrypted: string | null
      webhook_updated_at: Date | null
    }>(`SELECT * FROM integration_settings WHERE id = 1`)
    if (!row) return { ...DEFAULT_SETTINGS }
    return {
      stockManagedExternally: row.stock_managed_externally,
      webhookUrl: row.webhook_url,
      webhookSecretEncrypted: row.webhook_secret_encrypted,
      webhookUpdatedAt: row.webhook_updated_at,
    }
  }

  async save(s: IntegrationSettings) {
    await this.query(
      `INSERT INTO integration_settings (id, stock_managed_externally, webhook_url, webhook_secret_encrypted, webhook_updated_at, updated_at)
       VALUES (1, $1, $2, $3, $4, now())
       ON CONFLICT (id) DO UPDATE SET
         stock_managed_externally = EXCLUDED.stock_managed_externally,
         webhook_url = EXCLUDED.webhook_url,
         webhook_secret_encrypted = EXCLUDED.webhook_secret_encrypted,
         webhook_updated_at = EXCLUDED.webhook_updated_at,
         updated_at = now()`,
      [s.stockManagedExternally, s.webhookUrl, s.webhookSecretEncrypted, s.webhookUpdatedAt],
    )
  }
}

interface DeliveryRow {
  id: string
  event: WebhookDelivery['event']
  subject_id: string | null
  body: string | null
  status: DeliveryStatus
  attempts: number
  next_attempt_at: Date | null
  last_attempt_at: Date | null
  last_status_code: number | null
  last_error: string | null
  delivered_at: Date | null
  created_at: Date
}

const toDelivery = (r: DeliveryRow) =>
  WebhookDelivery.restore({
    id: r.id,
    event: r.event,
    subjectId: r.subject_id,
    body: r.body,
    status: r.status,
    attempts: Number(r.attempts),
    nextAttemptAt: r.next_attempt_at,
    lastAttemptAt: r.last_attempt_at,
    lastStatusCode: r.last_status_code === null ? null : Number(r.last_status_code),
    lastError: r.last_error,
    deliveredAt: r.delivered_at,
    createdAt: r.created_at,
  })

@Injectable()
export class SqlWebhookDeliveryRepository extends SqlRepository implements WebhookDeliveryRepository {
  async insert(d: WebhookDelivery) {
    const s = d.toSnapshot()
    await this.query(
      `INSERT INTO integration_webhook_deliveries (id, event, subject_id, body, status, attempts, next_attempt_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [s.id, s.event, s.subjectId, s.body, s.status, s.attempts, s.nextAttemptAt, s.createdAt],
    )
  }

  async hasUnsent(event: string, subjectId: string | null) {
    const rows = await this.query(
      `SELECT 1 FROM integration_webhook_deliveries
       WHERE status = 'pending' AND attempts = 0 AND body IS NULL AND event = $1 AND subject_id IS NOT DISTINCT FROM $2::uuid
       LIMIT 1`,
      [event, subjectId],
    )
    return rows.length > 0
  }

  async claimDue(limit: number, now: Date) {
    // Trava por 2 min (mais que o timeout de 10 s): se a instância cair no meio, outra pega depois
    // UPDATE ... RETURNING: o TypeORM devolve [linhas, quantidade]
    const [rows] = await this.query<DeliveryRow[] | number>(
      `UPDATE integration_webhook_deliveries d SET locked_until = $2::timestamptz + interval '2 minutes'
       WHERE d.id IN (
         SELECT id FROM integration_webhook_deliveries
         WHERE status = 'pending' AND next_attempt_at <= $2 AND (locked_until IS NULL OR locked_until < $2)
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING d.*`,
      [limit, now],
    )
    return (rows as DeliveryRow[]).sort((a, b) => a.created_at.getTime() - b.created_at.getTime()).map(toDelivery)
  }

  async save(d: WebhookDelivery) {
    const s = d.toSnapshot()
    await this.query(
      `UPDATE integration_webhook_deliveries SET
         body = $2, status = $3, attempts = $4, next_attempt_at = $5, last_attempt_at = $6,
         last_status_code = $7, last_error = $8, delivered_at = $9, locked_until = NULL
       WHERE id = $1`,
      [s.id, s.body, s.status, s.attempts, s.nextAttemptAt, s.lastAttemptAt, s.lastStatusCode, s.lastError, s.deliveredAt],
    )
  }

  async findById(id: string) {
    const [row] = await this.query<DeliveryRow>(`SELECT * FROM integration_webhook_deliveries WHERE id = $1`, [id])
    return row ? toDelivery(row) : null
  }

  async recent(limit: number, status?: DeliveryStatus) {
    const rows = await this.query<DeliveryRow>(
      `SELECT * FROM integration_webhook_deliveries WHERE ($2::text IS NULL OR status = $2) ORDER BY created_at DESC LIMIT $1`,
      [limit, status ?? null],
    )
    return rows.map(toDelivery)
  }

  async countByStatus() {
    const rows = await this.query<{ status: DeliveryStatus; n: string }>(
      `SELECT status, count(*) AS n FROM integration_webhook_deliveries GROUP BY status`,
    )
    const counts = { [DeliveryStatus.PENDING]: 0, [DeliveryStatus.DELIVERED]: 0, [DeliveryStatus.FAILED]: 0 }
    for (const r of rows) counts[r.status] = Number(r.n)
    return counts
  }

  async purgeDeliveredBefore(date: Date) {
    await this.query(`DELETE FROM integration_webhook_deliveries WHERE status = 'delivered' AND delivered_at < $1`, [date])
  }
}

@Injectable()
export class SqlIdempotencyStore extends SqlRepository implements IdempotencyStore {
  async begin(apiKeyId: string, key: string, requestHash: string, now: Date): Promise<IdempotencyBegin> {
    // Chave usada há mais de 24 h vale como nova
    await this.query(
      `DELETE FROM integration_idempotency_keys WHERE api_key_id = $1 AND key = $2 AND created_at < $3::timestamptz - interval '24 hours'`,
      [apiKeyId, key, now],
    )
    // Quem inserir primeiro processa; as requisições simultâneas com a mesma chave caem no SELECT abaixo
    const inserted = await this.query(
      `INSERT INTO integration_idempotency_keys (api_key_id, key, request_hash, created_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (api_key_id, key) DO NOTHING RETURNING 1`,
      [apiKeyId, key, requestHash, now],
    )
    if (inserted.length) return { state: 'new' }
    const [row] = await this.query<{ request_hash: string; status_code: number | null; response: string | null }>(
      `SELECT request_hash, status_code, response FROM integration_idempotency_keys WHERE api_key_id = $1 AND key = $2`,
      [apiKeyId, key],
    )
    if (!row) return this.begin(apiKeyId, key, requestHash, now)
    if (row.request_hash !== requestHash) return { state: 'mismatch' }
    if (row.status_code === null) return { state: 'in_progress' }
    // Texto, não jsonb: a resposta repetida sai idêntica à original (jsonb reordenaria as chaves)
    return { state: 'replay', statusCode: Number(row.status_code), body: row.response === null ? null : JSON.parse(row.response) }
  }

  async complete(apiKeyId: string, key: string, statusCode: number, body: unknown) {
    await this.query(
      `UPDATE integration_idempotency_keys SET status_code = $3, response = $4 WHERE api_key_id = $1 AND key = $2`,
      [apiKeyId, key, statusCode, JSON.stringify(body)],
    )
  }

  async abort(apiKeyId: string, key: string) {
    await this.query(`DELETE FROM integration_idempotency_keys WHERE api_key_id = $1 AND key = $2 AND status_code IS NULL`, [apiKeyId, key])
  }

  async purgeBefore(date: Date) {
    await this.query(`DELETE FROM integration_idempotency_keys WHERE created_at < $1`, [date])
  }
}

interface FulfillmentRow {
  invoice: (Omit<NonNullable<OrderFulfillment['invoice']>, 'issuedAt'> & { issuedAt: string | null }) | null
  shipment: (Omit<NonNullable<OrderFulfillment['shipment']>, 'shippedAt'> & { shippedAt: string | null }) | null
  delivered_at: Date | null
}

@Injectable()
export class SqlFulfillmentRepository extends SqlRepository implements FulfillmentRepository {
  async get(orderId: string): Promise<OrderFulfillment | null> {
    const [row] = await this.query<FulfillmentRow>(`SELECT invoice, shipment, delivered_at FROM order_fulfillments WHERE order_id = $1`, [orderId])
    if (!row) return null
    const date = (v: string | null) => (v ? new Date(v) : null)
    return {
      ...EMPTY_FULFILLMENT,
      invoice: row.invoice ? { ...row.invoice, issuedAt: date(row.invoice.issuedAt) } : null,
      shipment: row.shipment ? { ...row.shipment, shippedAt: date(row.shipment.shippedAt) } : null,
      deliveredAt: row.delivered_at,
    }
  }

  async save(orderId: string, f: OrderFulfillment) {
    await this.query(
      `INSERT INTO order_fulfillments (order_id, invoice, shipment, delivered_at, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, now())
       ON CONFLICT (order_id) DO UPDATE SET
         invoice = EXCLUDED.invoice, shipment = EXCLUDED.shipment, delivered_at = EXCLUDED.delivered_at, updated_at = now()`,
      [orderId, f.invoice ? JSON.stringify(f.invoice) : null, f.shipment ? JSON.stringify(f.shipment) : null, f.deliveredAt],
    )
  }
}
