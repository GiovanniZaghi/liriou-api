import { randomUUID } from 'node:crypto'

export enum StockMovementType {
  /** Lançamento manual no painel */
  ENTRADA = 'entrada',
  SAIDA = 'saida',
  /** Pedido aguardando pagamento separou as peças (saldo físico não muda) */
  RESERVA = 'reserva',
  /** Reserva desfeita: pedido cancelado/vencido ou item removido */
  LIBERACAO = 'liberacao',
  /** Pagamento confirmado: saiu do saldo físico */
  VENDA = 'venda',
  /** Peças de pedido pago que voltaram (cancelamento/estorno ou item removido) */
  DEVOLUCAO = 'devolucao',
  /** Saldo absoluto informado pelo ERP (Synk) */
  AJUSTE = 'ajuste',
}

export interface StockMovementProps {
  id: string
  productId: string
  /** Pedido que causou o movimento (reserva/venda/devolução) */
  orderId: string | null
  type: StockMovementType
  quantity: number
  balanceAfter: number
  reason: string | null
  createdBy: string | null
  createdAt: Date
}

/** Registro imutável de uma entrada/saída de estoque (histórico/auditoria). */
export class StockMovement {
  private constructor(private readonly props: StockMovementProps) {}

  static record(input: Omit<StockMovementProps, 'id' | 'createdAt'>): StockMovement {
    return new StockMovement({ ...input, id: randomUUID(), createdAt: new Date() })
  }

  static restore(props: StockMovementProps): StockMovement {
    return new StockMovement(props)
  }

  get id() { return this.props.id }
  get productId() { return this.props.productId }
  get orderId() { return this.props.orderId }
  get type() { return this.props.type }
  get quantity() { return this.props.quantity }
  get balanceAfter() { return this.props.balanceAfter }
  get reason() { return this.props.reason }
  get createdBy() { return this.props.createdBy }
  get createdAt() { return this.props.createdAt }
}
