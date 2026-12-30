import type { OrderItem } from './order'

/**
 * Peças que o pedido consome, por produto. Kit montado abre nas peças (quantidade da composição × kits);
 * o próprio kit não tem saldo. Item comum (ou kit antigo, sem composição) consome ele mesmo.
 */
export function stockNeedsOf(items: readonly OrderItem[]): Map<string, number> {
  const needs = new Map<string, number>()
  const add = (productId: string, quantity: number) => needs.set(productId, (needs.get(productId) ?? 0) + quantity)
  for (const item of items) {
    if (item.kitContents?.length) for (const c of item.kitContents) add(c.productId, c.quantity * item.quantity)
    else add(item.productId, item.quantity)
  }
  return needs
}
