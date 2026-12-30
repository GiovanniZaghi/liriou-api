import { Injectable } from '@nestjs/common'
import type { UseCase } from '../../../../shared/application/use-case'
import { buildableKits, type KitComposition } from '../../domain/kit-composition'
import { KitCompositionRepository } from '../../domain/kit-composition.repository'
import type { Product } from '../../domain/product'
import { ProductCategory } from '../../domain/product-category'
import { ProductGroupRepository } from '../../domain/product-group.repository'
import { ProductNotFoundError } from '../../domain/product.errors'
import { ProductRepository } from '../../domain/product.repository'

export interface CatalogGroupRef {
  id: string
  slug: string
  name: string
}

/**
 * Tudo o que a vitrine precisa para montar os cards:
 * modelo de cada cor, composição dos kits, produtos das peças fixas e as cores de cada modelo.
 */
export class CatalogContext {
  constructor(
    private readonly groupOfProduct: Map<string, CatalogGroupRef>,
    private readonly groupsById: Map<string, CatalogGroupRef>,
    private readonly compositions: Map<string, KitComposition>,
    /** Produtos citados em kits (inclusive inativos, para mostrar como esgotado) */
    private readonly componentProducts: Map<string, Product>,
    /** Cores ativas de cada modelo, na ordem da vitrine */
    private readonly groupOptions: Map<string, Product[]>,
  ) {}

  groupOf(productId: string) { return this.groupOfProduct.get(productId) ?? null }
  group(groupId: string) { return this.groupsById.get(groupId) ?? null }
  composition(kitId: string) { return this.compositions.get(kitId) ?? null }
  componentProduct(id: string) { return this.componentProducts.get(id) ?? null }
  options(groupId: string) { return this.groupOptions.get(groupId) ?? [] }

  /**
   * Kit montado usa o estoque das peças (as mesmas vendidas soltas): disponível se dá para montar ao menos 1.
   * Kit antigo, sem composição, continua com saldo próprio.
   */
  kitAvailable(kit: Product): boolean {
    const composition = this.composition(kit.id)
    if (!composition || composition.isEmpty) return kit.inStock
    const available = (id: string) => {
      const p = this.componentProduct(id) ?? this.optionById(id)
      return p?.isActive ? p.available : 0
    }
    return buildableKits(composition, available, (groupId) => this.options(groupId).map((p) => p.id)) > 0
  }

  private optionById(id: string) {
    for (const list of this.groupOptions.values()) {
      const found = list.find((p) => p.id === id)
      if (found) return found
    }
    return null
  }
}

export interface CatalogResult {
  products: Product[]
  context: CatalogContext
}

@Injectable()
export class CatalogContextLoader {
  constructor(
    private readonly products: ProductRepository,
    private readonly groups: ProductGroupRepository,
    private readonly compositions: KitCompositionRepository,
  ) {}

  /** `active` = produtos ativos da vitrine (base para as cores dos modelos) */
  async load(active: Product[]): Promise<CatalogContext> {
    const kits = active.filter((p) => p.category === ProductCategory.KIT).map((p) => p.id)
    const [groups, compositions] = await Promise.all([this.groups.list(), this.compositions.findByKitIds(kits)])

    const groupsById = new Map(groups.map((g) => [g.id, { id: g.id, slug: g.slug, name: g.name }]))
    const groupOfProduct = new Map<string, CatalogGroupRef>()
    const groupOptions = new Map<string, Product[]>()
    const activeById = new Map(active.map((p) => [p.id, p]))
    for (const g of groups) {
      const ref = groupsById.get(g.id)!
      for (const id of g.productIds) groupOfProduct.set(id, ref)
    }
    // Cores na mesma ordem da vitrine (a do catálogo), como no card do modelo
    for (const p of active) {
      const ref = groupOfProduct.get(p.id)
      if (ref) groupOptions.set(ref.id, [...(groupOptions.get(ref.id) ?? []), p])
    }

    const fixedIds = [...compositions.values()].flatMap((c) => c.productIds)
    const missing = fixedIds.filter((id) => !activeById.has(id))
    const extra = missing.length ? await this.products.findByIds(missing) : []
    const componentProducts = new Map([...active, ...extra].filter((p) => fixedIds.includes(p.id)).map((p) => [p.id, p]))

    return new CatalogContext(groupOfProduct, groupsById, compositions, componentProducts, groupOptions)
  }
}

/** Vitrine pública: só produtos ativos, na ordem definida no dashboard. */
@Injectable()
export class ListCatalogProductsUseCase implements UseCase<{ q?: string; category?: ProductCategory }, CatalogResult> {
  constructor(
    private readonly products: ProductRepository,
    private readonly contexts: CatalogContextLoader,
  ) {}

  async execute(filters: { q?: string; category?: ProductCategory }) {
    const all = await this.products.listCatalog({})
    const products = filters.q || filters.category ? await this.products.listCatalog(filters) : all
    return { products, context: await this.contexts.load(all) }
  }
}

@Injectable()
export class GetCatalogProductUseCase implements UseCase<string, { product: Product; context: CatalogContext }> {
  constructor(
    private readonly products: ProductRepository,
    private readonly contexts: CatalogContextLoader,
  ) {}

  async execute(slug: string) {
    const product = await this.products.findBySlug(slug)
    if (!product || !product.isActive) throw new ProductNotFoundError()
    return { product, context: await this.contexts.load(await this.products.listCatalog({})) }
  }
}
