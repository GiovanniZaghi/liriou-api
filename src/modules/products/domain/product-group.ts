import { randomUUID } from 'node:crypto'
import { ValidationError } from '../../../shared/domain/domain-error'

export interface ProductGroupProps {
  id: string
  slug: string
  /** Nome do modelo na vitrine (ex.: "Rotineira") */
  name: string
  /** Cores do modelo: cada uma é um produto, na ordem em que aparecem no seletor */
  productIds: string[]
  createdAt: Date
  updatedAt: Date
}

export const GROUP_NAME_MAX = 80
export const GROUP_MAX_PRODUCTS = 60

/** "Rotineira Lisa" → "rotineira-lisa" */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, GROUP_NAME_MAX)
}

/**
 * Modelo: junta várias cores (produtos) num card só na vitrine.
 * Estoque, preço, foto e SKU continuam por cor; o modelo só agrupa e dá o nome.
 */
export class ProductGroup {
  private constructor(private props: ProductGroupProps) {}

  static create(name: string, productIds: string[]): ProductGroup {
    const now = new Date()
    const group = new ProductGroup({ id: randomUUID(), slug: '', name: '', productIds: [], createdAt: now, updatedAt: now })
    group.update(name, productIds)
    return group
  }

  static restore(props: ProductGroupProps): ProductGroup {
    return new ProductGroup(props)
  }

  update(name: string, productIds: string[]): void {
    const clean = name.trim().replace(/\s+/g, ' ')
    const ids = [...new Set(productIds)]
    const errors: Record<string, string> = {}
    if (clean.length < 2 || clean.length > GROUP_NAME_MAX) errors.name = `Nome do modelo entre 2 e ${GROUP_NAME_MAX} letras`
    else if (!slugify(clean)) errors.name = 'Use letras ou números no nome'
    if (ids.length === 0) errors.productIds = 'Escolha pelo menos uma cor'
    if (ids.length > GROUP_MAX_PRODUCTS) errors.productIds = `No máximo ${GROUP_MAX_PRODUCTS} cores por modelo`
    if (Object.keys(errors).length) throw new ValidationError(errors)
    this.props = { ...this.props, name: clean, slug: slugify(clean), productIds: ids, updatedAt: new Date() }
  }

  get id() { return this.props.id }
  get slug() { return this.props.slug }
  get name() { return this.props.name }
  get productIds(): readonly string[] { return this.props.productIds }
  get createdAt() { return this.props.createdAt }
  get updatedAt() { return this.props.updatedAt }
}
