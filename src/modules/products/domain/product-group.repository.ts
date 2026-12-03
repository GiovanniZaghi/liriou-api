import type { ProductGroup } from './product-group'

export abstract class ProductGroupRepository {
  /** Todos os modelos, com as cores na ordem do seletor */
  abstract list(): Promise<ProductGroup[]>
  abstract findById(id: string): Promise<ProductGroup | null>
  /** Slug já usado por outro modelo? */
  abstract slugTaken(slug: string, ignoreId?: string): Promise<boolean>
  /** Grava o modelo e as cores dele (tira do modelo as que saíram; um produto só fica em um modelo) */
  abstract save(group: ProductGroup): Promise<void>
  /** Apaga o modelo; as cores voltam a ser produtos soltos */
  abstract delete(id: string): Promise<void>
  /** Modelo de cada produto (para validar a cor escolhida num kit) */
  abstract groupIdsOf(productIds: string[]): Promise<Map<string, string | null>>
}
