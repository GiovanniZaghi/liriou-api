import type { ApiKey } from './api-key'
import type { IntegrationSettings } from './integration-settings'
import type { DeliveryStatus, WebhookDelivery } from './webhook-delivery'

export abstract class ApiKeyRepository {
  abstract save(key: ApiKey): Promise<void>
  abstract findById(id: string): Promise<ApiKey | null>
  abstract findByHash(keyHash: string): Promise<ApiKey | null>
  abstract list(): Promise<ApiKey[]>
  abstract touchLastUsed(id: string, at: Date): Promise<void>
}

export abstract class IntegrationSettingsRepository {
  abstract get(): Promise<IntegrationSettings>
  abstract save(settings: IntegrationSettings): Promise<void>
}

export abstract class WebhookDeliveryRepository {
  abstract insert(delivery: WebhookDelivery): Promise<void>
  /** Já existe o mesmo evento na fila, ainda não tentado? (evita mandar 10 stock.changed seguidos do mesmo produto) */
  abstract hasUnsent(event: string, subjectId: string | null): Promise<boolean>
  /** Reserva para envio (SKIP LOCKED: várias instâncias não pegam o mesmo evento) as entregas vencidas */
  abstract claimDue(limit: number, now: Date): Promise<WebhookDelivery[]>
  abstract save(delivery: WebhookDelivery): Promise<void>
  abstract findById(id: string): Promise<WebhookDelivery | null>
  abstract recent(limit: number, status?: DeliveryStatus): Promise<WebhookDelivery[]>
  abstract countByStatus(): Promise<Record<DeliveryStatus, number>>
  /** Apaga entregas concluídas antigas (a fila não cresce para sempre) */
  abstract purgeDeliveredBefore(date: Date): Promise<void>
}

export type IdempotencyBegin =
  | { state: 'new' }
  | { state: 'replay'; statusCode: number; body: unknown }
  /** Mesma chave com outro corpo */
  | { state: 'mismatch' }
  /** Mesma chave ainda sendo processada (requisições simultâneas) */
  | { state: 'in_progress' }

export abstract class IdempotencyStore {
  abstract begin(apiKeyId: string, key: string, requestHash: string, now: Date): Promise<IdempotencyBegin>
  abstract complete(apiKeyId: string, key: string, statusCode: number, body: unknown): Promise<void>
  /** Libera a chave se o processamento falhou (o ERP pode tentar de novo com a mesma chave) */
  abstract abort(apiKeyId: string, key: string): Promise<void>
  abstract purgeBefore(date: Date): Promise<void>
}

export interface WebhookRequest {
  url: string
  headers: Record<string, string>
  body: string
  timeoutMs: number
}

/** Envio HTTP do webhook. `statusCode` null = não houve resposta (timeout, DNS, conexão recusada) */
export abstract class WebhookSender {
  abstract send(request: WebhookRequest): Promise<{ statusCode: number | null; error: string | null }>
}

/** Criptografia simétrica de segredos guardados no banco */
export abstract class SecretBox {
  abstract get isConfigured(): boolean
  abstract encrypt(plain: string): string
  abstract decrypt(sealed: string): string
}
