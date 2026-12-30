import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'

/**
 * Limite de requisições: por IP, como sempre; na API de integração, por chave (o ERP pode chamar de vários IPs,
 * e vários clientes atrás do mesmo IP não devem dividir o limite). A chave entra só como hash.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const auth: unknown = req.headers?.authorization
    const path: string = req.originalUrl ?? req.url ?? ''
    if (typeof auth === 'string' && auth.startsWith('Bearer ') && path.includes('/integration/v1/')) {
      return `integration:${createHash('sha256').update(auth.slice(7).trim()).digest('hex').slice(0, 32)}`
    }
    return super.getTracker(req)
  }
}
