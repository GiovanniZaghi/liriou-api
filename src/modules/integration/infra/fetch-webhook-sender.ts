import { Injectable } from '@nestjs/common'
import { WebhookSender, type WebhookRequest } from '../domain/ports'

/** POST com timeout. Não segue redirecionamento (o webhook precisa responder na URL cadastrada). */
@Injectable()
export class FetchWebhookSender extends WebhookSender {
  async send({ url, headers, body, timeoutMs }: WebhookRequest) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Liriou-Webhooks/1', ...headers },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      })
      // Corpo da resposta não importa; ler e descartar libera a conexão
      await res.arrayBuffer().catch(() => undefined)
      return { statusCode: res.status, error: res.ok ? null : `HTTP ${res.status}` }
    } catch (err) {
      const e = err as Error
      const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError'
      return { statusCode: null, error: timedOut ? `Sem resposta em ${timeoutMs / 1000} s` : `Falha de conexão: ${e.message}`.slice(0, 300) }
    }
  }
}
