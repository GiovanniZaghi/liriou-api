import { toCents, toReais } from '../../../../shared/domain/money'
import { isoDate } from '../../../../shared/presentation/http/format'
import { DEFAULT_PACKAGE, type Product, type ProductDetails } from '../../domain/product'
import type { StockMovement } from '../../domain/stock-movement'
import type { CatalogContext } from '../../application/use-cases/catalog.use-cases'
import type { KitComposition } from '../../domain/kit-composition'
import type { ProductGroup } from '../../domain/product-group'
import type { CreateProductDto, UpdateProductDto } from './dto/product.dto'

/** Peça/cor como a vitrine mostra (sem SKU nem quantidade em estoque) */
function presentSwatch(p: Product) {
  return {
    id: p.id,
    name: p.name,
    colorName: p.colorName,
    colorHex: p.colorHex,
    image: p.imageUrl,
    inStock: p.isActive && p.inStock,
  }
}

type Swatch = ReturnType<typeof presentSwatch>
type CatalogKitComponent =
  | { id: string; quantity: number; kind: 'fixed'; product: Swatch }
  | { id: string; quantity: number; kind: 'choice'; group: { slug: string; name: string }; options: Swatch[] }

/** Itens do kit para a vitrine: peças fixas e partes em que a cliente escolhe a cor */
function presentKitComponents(kit: Product, ctx: CatalogContext): CatalogKitComponent[] {
  const composition = ctx.composition(kit.id)
  if (!composition || composition.isEmpty) return []
  return composition.components.flatMap((c): CatalogKitComponent[] => {
    if (c.productId) {
      const product = ctx.componentProduct(c.productId)
      return product ? [{ id: c.id, quantity: c.quantity, kind: 'fixed' as const, product: presentSwatch(product) }] : []
    }
    const group = ctx.group(c.groupId!)
    if (!group) return []
    return [
      {
        id: c.id,
        quantity: c.quantity,
        kind: 'choice' as const,
        group: { slug: group.slug, name: group.name },
        options: ctx.options(group.id).map(presentSwatch),
      },
    ]
  })
}

/** Visão pública da vitrine: sem SKU, quantidade em estoque ou dados internos. */
export function presentCatalogProduct(p: Product, ctx: CatalogContext) {
  const group = ctx.groupOf(p.id)
  const components = presentKitComponents(p, ctx)
  const isKit = p.kit !== null || components.length > 0
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    category: p.category,
    price: toReais(p.priceCents),
    compareAtPrice: p.isOnSale ? toReais(p.compareAtPriceCents!) : null,
    colorName: p.colorName,
    colorHex: p.colorHex,
    badge: p.badge,
    image: p.imageUrl,
    hoverImage: p.hoverImageUrl ?? p.imageUrl,
    gallery: p.gallery,
    /** Modelo que junta as cores num card só (null = produto solto) */
    group: group ? { slug: group.slug, name: group.name } : null,
    kit: isKit ? { tag: '', contents: '', perks: [], note: '', ...(p.kit ?? {}), components } : null,
    inStock: isKit ? ctx.kitAvailable(p) : p.inStock,
    /** Para ordenar por "Novidades" na vitrine */
    createdAt: isoDate(p.createdAt),
  }
}

export function presentProductGroup(g: ProductGroup) {
  return { id: g.id, slug: g.slug, name: g.name, productIds: [...g.productIds], updatedAt: isoDate(g.updatedAt) }
}

export function presentKitComposition(c: KitComposition) {
  return {
    kitId: c.kitId,
    components: c.components.map((x) => ({ id: x.id, quantity: x.quantity, productId: x.productId, groupId: x.groupId })),
  }
}

/** Visão completa para o dashboard (estoque). */
export function presentAdminProduct(p: Product) {
  return {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    name: p.name,
    description: p.description,
    category: p.category,
    price: toReais(p.priceCents),
    compareAtPrice: p.compareAtPriceCents === null ? null : toReais(p.compareAtPriceCents),
    colorName: p.colorName,
    colorHex: p.colorHex,
    badge: p.badge,
    imageUrl: p.imageUrl,
    hoverImageUrl: p.hoverImageUrl,
    gallery: p.gallery,
    kit: p.kit,
    stock: p.stock,
    /** Separado para pedidos aguardando pagamento */
    reserved: p.reserved,
    /** O que dá para vender agora (stock − reserved) */
    available: p.available,
    minStock: p.minStock,
    isLowStock: p.isLowStock,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
    ...p.packageSize,
    createdAt: isoDate(p.createdAt),
    updatedAt: isoDate(p.updatedAt),
  }
}

export function presentStockMovement(m: StockMovement) {
  return {
    id: m.id,
    productId: m.productId,
    orderId: m.orderId,
    type: m.type,
    quantity: m.quantity,
    balanceAfter: m.balanceAfter,
    reason: m.reason,
    createdBy: m.createdBy,
    createdAt: isoDate(m.createdAt),
  }
}

/** DTO HTTP (reais) → entrada do domínio (centavos). */
export function toProductDetails(dto: CreateProductDto): ProductDetails {
  return {
    slug: dto.slug,
    sku: dto.sku,
    name: dto.name,
    description: dto.description ?? '',
    category: dto.category,
    priceCents: toCents(dto.price),
    compareAtPriceCents: dto.compareAtPrice ? toCents(dto.compareAtPrice) : null,
    colorName: dto.colorName ?? null,
    colorHex: dto.colorHex ?? null,
    badge: dto.badge ?? null,
    imageUrl: dto.imageUrl,
    hoverImageUrl: dto.hoverImageUrl ?? null,
    gallery: dto.gallery ?? [],
    kit: dto.kit ?? null,
    minStock: dto.minStock ?? 0,
    isActive: dto.isActive ?? true,
    sortOrder: dto.sortOrder ?? 0,
    weightGrams: dto.weightGrams ?? DEFAULT_PACKAGE.weightGrams,
    lengthCm: dto.lengthCm ?? DEFAULT_PACKAGE.lengthCm,
    widthCm: dto.widthCm ?? DEFAULT_PACKAGE.widthCm,
    heightCm: dto.heightCm ?? DEFAULT_PACKAGE.heightCm,
  }
}

/** PATCH: só os campos enviados; `null` limpa campos opcionais. */
export function toProductChanges(dto: UpdateProductDto): Partial<ProductDetails> {
  const { price, compareAtPrice, description, gallery, ...rest } = dto
  const changes: Partial<ProductDetails> = Object.fromEntries(
    Object.entries(rest).filter(([, v]) => v !== undefined),
  ) as Partial<ProductDetails>
  if (price !== undefined) changes.priceCents = toCents(price)
  if (compareAtPrice !== undefined) changes.compareAtPriceCents = compareAtPrice ? toCents(compareAtPrice) : null
  if (description !== undefined) changes.description = description ?? ''
  if (gallery !== undefined) changes.gallery = gallery ?? []
  return changes
}
