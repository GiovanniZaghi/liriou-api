import { BusinessRuleError } from '../domain/domain-error'

/** Quem manda no saldo físico: a própria loja (painel) ou um ERP integrado (Synk). */
export abstract class StockManagement {
  /** true = saldo vem do ERP; painel e API do admin não podem lançar estoque */
  abstract isExternal(): Promise<boolean>
}

export class StockManagedExternallyError extends BusinessRuleError {
  constructor() {
    super('Estoque gerenciado pelo Synk. Ajuste o saldo por lá.', 'STOCK_MANAGED_EXTERNALLY')
  }
}
