import { Injectable } from '@nestjs/common'
import type { KitComposition, KitSelection } from '../domain/kit-composition'
import { KitSelectionError } from '../domain/kit-composition'
import { KitCompositionRepository } from '../domain/kit-composition.repository'
import type { Product } from '../domain/product'
import { ProductGroupRepository } from '../domain/product-group.repository'
import { ProductRepository } from '../domain/product.repository'

/** Uma peça dentro de 1 kit, com o produto (nome, cor, foto, estoque) já carregado */
export interface KitContent {
  product: Product
  quantity: number
  chosen: boolean
}

/** Dados carregados de uma vez para resolver vários kits (sacola inteira, pedido inteiro). */
export class KitContentsContext {
  constructor(
    private readonly compositions: Map<string, KitComposition>,
    private readonly groupOf: Map<string, string | null>,
    private readonly products: Map<string, Product>,
  ) {}

  composition(kitId: string): KitComposition | null {
    return this.compositions.get(kitId) ?? null
  }

  /**
   * Conteúdo de 1 kit com as escolhas da cliente. null = produto sem composição (item comum ou kit antigo).
   * Lança KitSelectionError se faltar escolha, a cor não for do modelo ou alguma peça tiver sido excluída.
   */
  contentsFor(kitId: string, selections: readonly KitSelection[]): KitContent[] | null {
    const composition = this.compositions.get(kitId)
    if (!composition || composition.isEmpty) {
      if (selections.length) throw new KitSelectionError('Este produto não tem cores para escolher.')
      return null
    }
    return composition.resolve(selections, (id) => this.groupOf.get(id) ?? null).map((line) => {
      const product = this.products.get(line.productId)
      if (!product) throw new KitSelectionError('Uma peça deste kit não está mais disponível.')
      return { product, quantity: line.quantity, chosen: line.chosen }
    })
  }
}

/** Carrega composições, modelos e produtos das peças para resolver o conteúdo dos kits. */
@Injectable()
export class KitContentsLoader {
  constructor(
    private readonly compositions: KitCompositionRepository,
    private readonly groups: ProductGroupRepository,
    private readonly products: ProductRepository,
  ) {}

  async load(lines: { productId: string; selections: readonly KitSelection[] }[]): Promise<KitContentsContext> {
    const compositions = await this.compositions.findByKitIds([...new Set(lines.map((l) => l.productId))])
    const chosen = lines.flatMap((l) => l.selections.map((s) => s.productId))
    const fixed = [...compositions.values()].flatMap((c) => c.productIds)
    const ids = [...new Set([...chosen, ...fixed])]
    const [groupOf, found] = await Promise.all([this.groups.groupIdsOf(chosen), this.products.findByIds(ids)])
    return new KitContentsContext(compositions, groupOf, new Map(found.map((p) => [p.id, p])))
  }
}
