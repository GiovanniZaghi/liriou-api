import { ConflictError, NotFoundError } from '../../../shared/domain/domain-error'

export class ProductGroupNotFoundError extends NotFoundError {
  constructor() {
    super('Modelo não encontrado', 'PRODUCT_GROUP_NOT_FOUND')
  }
}

export class ProductGroupNameTakenError extends ConflictError {
  constructor() {
    super('Já existe um modelo com esse nome', 'PRODUCT_GROUP_NAME_TAKEN')
  }
}
