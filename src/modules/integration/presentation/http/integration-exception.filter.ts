import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'
import { DomainError } from '../../../../shared/domain/domain-error'
import { STATUS_BY_KIND } from '../../../../shared/presentation/http/domain-exception.filter'

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'INVALID_API_KEY',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
}

/**
 * Erros da API de integração no formato do contrato:
 * `{ "error": { "code": "SKU_NOT_FOUND", "message": "...", "fields"?: { campo: mensagem } } }`.
 */
@Catch()
export class IntegrationExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(IntegrationExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    const { status, body } = this.translate(exception)
    if (status >= 500) this.logger.error(exception instanceof Error ? exception.stack : String(exception))
    res.status(status).json({ error: body })
  }

  private translate(exception: unknown): { status: number; body: { code: string; message: string; fields?: Record<string, string> } } {
    if (exception instanceof DomainError) {
      return {
        status: STATUS_BY_KIND[exception.kind],
        body: {
          code: exception.code,
          message: exception.message,
          ...('fields' in exception ? { fields: (exception as { fields: Record<string, string> }).fields } : {}),
        },
      }
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const response = exception.getResponse() as string | { code?: string; message?: string | string[]; errors?: Record<string, string> }
      const raw = typeof response === 'string' ? response : response.message
      const message = (Array.isArray(raw) ? raw[0] : raw) ?? exception.message
      const code = (typeof response === 'object' && response.code) || CODE_BY_STATUS[status] || 'HTTP_ERROR'
      const fields = typeof response === 'object' ? response.errors : undefined
      return {
        status,
        body: {
          code,
          message: status === 429 ? 'Muitas requisições. Limite: 120 por minuto por chave.' : message,
          ...(fields ? { fields } : {}),
        },
      }
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { code: 'INTERNAL_ERROR', message: 'Erro inesperado. Tente de novo.' } }
  }
}
