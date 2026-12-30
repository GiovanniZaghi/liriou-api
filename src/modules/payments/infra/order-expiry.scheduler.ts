import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Env } from '../../../config/env'
import { ExpireUnpaidOrdersUseCase } from '../application/expire-orders.use-case'

const EVERY_MS = 5 * 60_000

/**
 * Roda o vencimento de pedidos a cada 5 minutos dentro da própria API (sem dependência extra).
 * Com mais de uma instância, cada pedido é travado na transação: não há cancelamento duplicado.
 */
@Injectable()
export class OrderExpiryScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OrderExpiryScheduler.name)
  private timer?: NodeJS.Timeout
  private running = false

  constructor(
    private readonly expire: ExpireUnpaidOrdersUseCase,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return
    this.timer = setInterval(() => void this.tick(), EVERY_MS)
    this.timer.unref()
  }

  onApplicationShutdown() {
    clearInterval(this.timer)
  }

  async tick() {
    if (this.running) return
    this.running = true
    try {
      await this.expire.execute()
    } catch (err) {
      this.logger.error(`Vencimento de pedidos falhou: ${(err as Error).message}`)
    } finally {
      this.running = false
    }
  }
}
