import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Env } from '../../../config/env'
import { WebhookDispatcher } from '../application/webhook-dispatcher'
import { IdempotencyStore, WebhookDeliveryRepository } from '../domain/ports'

const DISPATCH_EVERY_MS = 15_000
const CLEANUP_EVERY_MS = 60 * 60_000
const DAY = 24 * 60 * 60_000

/**
 * Worker dos webhooks dentro da própria API: a cada 15 s envia o que venceu na fila.
 * Várias instâncias podem rodar juntas (cada evento é reservado com SKIP LOCKED).
 * De hora em hora limpa chaves de idempotência (> 24 h) e entregas concluídas (> 30 dias).
 */
@Injectable()
export class IntegrationScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IntegrationScheduler.name)
  private timers: NodeJS.Timeout[] = []
  private dispatching = false

  constructor(
    private readonly dispatcher: WebhookDispatcher,
    private readonly idempotency: IdempotencyStore,
    private readonly deliveries: WebhookDeliveryRepository,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return
    this.timers = [setInterval(() => void this.dispatch(), DISPATCH_EVERY_MS), setInterval(() => void this.cleanup(), CLEANUP_EVERY_MS)]
    for (const t of this.timers) t.unref()
  }

  onApplicationShutdown() {
    for (const t of this.timers) clearInterval(t)
  }

  async dispatch() {
    if (this.dispatching) return
    this.dispatching = true
    try {
      // Esvazia o que venceu (lotes de 20) antes de dormir de novo
      while ((await this.dispatcher.dispatchDue()) > 0);
    } catch (err) {
      this.logger.error(`Envio de webhooks falhou: ${(err as Error).message}`)
    } finally {
      this.dispatching = false
    }
  }

  async cleanup() {
    try {
      const now = Date.now()
      await this.idempotency.purgeBefore(new Date(now - DAY))
      await this.deliveries.purgeDeliveredBefore(new Date(now - 30 * DAY))
    } catch (err) {
      this.logger.warn(`Limpeza da integração falhou: ${(err as Error).message}`)
    }
  }
}
