import { BusinessRuleError } from '../../../shared/domain/domain-error'
import type { Product, StockMeta } from './product'
import type { StockMovement } from './stock-movement'

/** Situação das peças de um produto dentro de um pedido */
export enum ReservationStatus {
  /** Separadas, pedido aguardando pagamento */
  ATIVA = 'ativa',
  /** Pagamento confirmado: saíram do saldo físico */
  BAIXADA = 'baixada',
  /** Reserva desfeita antes do pagamento */
  LIBERADA = 'liberada',
  /** Pedido pago cancelado: as peças voltaram */
  DEVOLVIDA = 'devolvida',
}

export interface ReservationLine {
  productId: string
  quantity: number
  status: ReservationStatus
}

export interface OrderStockRef {
  orderId: string
  orderNumber: number
}

/** Quantidade necessária por produto (kits já abertos nas peças) */
export type StockNeeds = ReadonlyMap<string, number>

/** Em que pé está o estoque do pedido: reservado (aguardando pagamento) ou baixado (pago) */
export type OrderStockMode = 'reserved' | 'committed'

export class StockUnavailableError extends BusinessRuleError {
  constructor(readonly productIds: string[]) {
    super('Alguns itens não têm estoque suficiente.', 'STOCK_UNAVAILABLE')
  }
}

/**
 * Estoque de um pedido. Opera sobre os produtos e as linhas de reserva já carregados com lock
 * (a infraestrutura carrega, chama e grava o que mudou na mesma transação).
 *
 * Idempotência: cada linha só muda de status uma vez (ativa → baixada/liberada, baixada → devolvida).
 * Repetir `commit` ou `release` não mexe de novo no saldo. Pedido sem linhas (anterior ao controle
 * de estoque) não é movimentado.
 */
export class OrderStock {
  private readonly recorded: StockMovement[] = []
  private readonly changedLines = new Set<string>()
  private readonly changedProducts = new Set<string>()

  constructor(
    private readonly ref: OrderStockRef,
    private readonly products: ReadonlyMap<string, Product>,
    private readonly lines: Map<string, ReservationLine>,
  ) {}

  /** Pedido novo: separa as peças. Lança StockUnavailableError (sem mexer em nada) se faltar algo. */
  reserve(needs: StockNeeds): void {
    if (this.lines.size) return
    this.assertAvailable([...needs])
    for (const [productId, quantity] of needs) {
      if (quantity <= 0) continue
      this.record(this.product(productId).reserve(quantity, this.meta()))
      this.setLine(productId, quantity, ReservationStatus.ATIVA)
    }
  }

  /** Pagamento confirmado: o que estava reservado sai do saldo físico. */
  commit(): void {
    for (const line of this.lines.values()) {
      if (line.status !== ReservationStatus.ATIVA) continue
      const product = this.products.get(line.productId)
      if (product && line.quantity > 0) this.record(product.sellReserved(line.quantity, this.meta()))
      this.setLine(line.productId, line.quantity, ReservationStatus.BAIXADA)
    }
  }

  /** Pagamento aprovado depois de o pedido vencer: o que tinha sido liberado sai do saldo físico. */
  commitAfterExpiry(): void {
    for (const line of this.lines.values()) {
      if (line.status !== ReservationStatus.LIBERADA) continue
      const product = this.products.get(line.productId)
      if (product && line.quantity > 0) this.record(product.sellAfterPayment(line.quantity, this.meta()))
      this.setLine(line.productId, line.quantity, ReservationStatus.BAIXADA)
    }
  }

  /** Cancelamento: libera o que estava reservado e devolve o que já tinha saído. */
  release(): void {
    for (const line of this.lines.values()) {
      const product = this.products.get(line.productId)
      if (line.status === ReservationStatus.ATIVA) {
        if (product && line.quantity > 0) this.record(product.releaseReservation(line.quantity, this.meta()))
        this.setLine(line.productId, line.quantity, ReservationStatus.LIBERADA)
      } else if (line.status === ReservationStatus.BAIXADA) {
        if (product && line.quantity > 0) this.record(product.restock(line.quantity, this.meta()))
        this.setLine(line.productId, line.quantity, ReservationStatus.DEVOLVIDA)
      }
    }
  }

  /**
   * Itens do pedido trocados no painel: reserva/baixa só a diferença.
   * Lança StockUnavailableError (sem mexer em nada) se o que entrou não tiver disponível.
   */
  adjust(needs: StockNeeds, mode: OrderStockMode): void {
    if (!this.lines.size) return
    const status = mode === 'reserved' ? ReservationStatus.ATIVA : ReservationStatus.BAIXADA
    const current = (productId: string) => {
      const line = this.lines.get(productId)
      return line?.status === status ? line.quantity : 0
    }
    const ids = new Set([...needs.keys(), ...[...this.lines.values()].filter((l) => l.status === status).map((l) => l.productId)])
    const diffs = [...ids].map((productId) => [productId, (needs.get(productId) ?? 0) - current(productId)] as const)

    this.assertAvailable(diffs.filter(([, diff]) => diff > 0))
    for (const [productId, diff] of diffs) {
      if (diff === 0) continue
      const product = this.product(productId)
      if (diff > 0) this.record(mode === 'reserved' ? product.reserve(diff, this.meta()) : product.sell(diff, this.meta()))
      else this.record(mode === 'reserved' ? product.releaseReservation(-diff, this.meta()) : product.restock(-diff, this.meta()))
      this.setLine(productId, needs.get(productId) ?? 0, status)
    }
  }

  get movements(): readonly StockMovement[] { return this.recorded }
  /** Linhas de reserva a gravar (novas ou alteradas) */
  get dirtyLines(): ReservationLine[] { return [...this.changedLines].map((id) => this.lines.get(id)!) }
  /** Produtos cujo saldo ou reserva mudou */
  get dirtyProducts(): Product[] { return [...this.changedProducts].map((id) => this.products.get(id)!) }

  private assertAvailable(wanted: (readonly [string, number])[]) {
    const failed = wanted
      .filter(([productId, quantity]) => {
        const product = this.products.get(productId)
        // Só saldo: produto inativo já é barrado na sacola, e o painel pode trocar por um item fora da vitrine
        return quantity > 0 && (!product || product.available < quantity)
      })
      .map(([productId]) => productId)
    if (failed.length) throw new StockUnavailableError(failed)
  }

  private product(productId: string): Product {
    const product = this.products.get(productId)
    if (!product) throw new StockUnavailableError([productId])
    return product
  }

  private setLine(productId: string, quantity: number, status: ReservationStatus) {
    this.lines.set(productId, { productId, quantity, status })
    this.changedLines.add(productId)
  }

  private record(movement: StockMovement) {
    this.recorded.push(movement)
    this.changedProducts.add(movement.productId)
  }

  private meta(): StockMeta {
    return { orderId: this.ref.orderId, reason: `Pedido nº ${this.ref.orderNumber}` }
  }
}
