import { BusinessRuleError, ConflictError, DomainError, NotFoundError, UnauthorizedError } from '../../../shared/domain/domain-error'

export class InvalidApiKeyError extends UnauthorizedError {
  constructor() {
    super('Chave de integração inválida ou revogada.', 'INVALID_API_KEY')
  }
}

export class SkuNotFoundError extends NotFoundError {
  constructor(sku: string) {
    super(`Nenhum produto com o SKU "${sku}".`, 'SKU_NOT_FOUND')
  }
}

export class IdempotencyKeyRequiredError extends DomainError {
  readonly kind = 'validation'
  constructor() {
    super('Envie o cabeçalho Idempotency-Key (um UUID por requisição).', 'IDEMPOTENCY_KEY_REQUIRED')
  }
}

export class IdempotencyKeyReusedError extends BusinessRuleError {
  constructor() {
    super('Esta Idempotency-Key já foi usada com outro conteúdo. Gere uma chave nova.', 'IDEMPOTENCY_KEY_REUSED')
  }
}

export class IdempotencyInProgressError extends ConflictError {
  constructor() {
    super('Uma requisição com esta Idempotency-Key ainda está sendo processada.', 'IDEMPOTENCY_IN_PROGRESS')
  }
}

export class EncryptionNotConfiguredError extends BusinessRuleError {
  constructor() {
    super('A loja ainda não configurou a chave de criptografia (INTEGRATION_ENCRYPTION_KEY).', 'ENCRYPTION_NOT_CONFIGURED')
  }
}

export class WebhookNotConfiguredError extends BusinessRuleError {
  constructor() {
    super('Nenhum webhook cadastrado. Use PUT /integration/v1/webhook antes.', 'WEBHOOK_NOT_CONFIGURED')
  }
}

export class ApiKeyNotFoundError extends NotFoundError {
  constructor() {
    super('Chave não encontrada.', 'API_KEY_NOT_FOUND')
  }
}

export class DeliveryNotFoundError extends NotFoundError {
  constructor() {
    super('Evento não encontrado.', 'DELIVERY_NOT_FOUND')
  }
}
