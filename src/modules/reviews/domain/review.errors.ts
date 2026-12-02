import { BusinessRuleError, ConflictError, NotFoundError } from '../../../shared/domain/domain-error'

export class ReviewNotFoundError extends NotFoundError {
  constructor() {
    super('Avaliação não encontrada', 'REVIEW_NOT_FOUND')
  }
}

export class OrderNotDeliveredError extends BusinessRuleError {
  constructor() {
    super('A avaliação fica disponível depois que o pedido é entregue.', 'ORDER_NOT_DELIVERED')
  }
}

export class ReviewAlreadySentError extends ConflictError {
  constructor() {
    super('Você já avaliou este pedido. Obrigada!', 'REVIEW_ALREADY_SENT')
  }
}
