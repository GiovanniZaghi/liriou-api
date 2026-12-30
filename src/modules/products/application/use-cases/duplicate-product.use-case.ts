import { Injectable } from '@nestjs/common'
import { IntegrationEvents } from '../../../../shared/application/integration-events'
import type { UseCase } from '../../../../shared/application/use-case'
import { KitComposition } from '../../domain/kit-composition'
import { KitCompositionRepository } from '../../domain/kit-composition.repository'
import { Product } from '../../domain/product'
import { ProductNotFoundError } from '../../domain/product.errors'
import { GROUP_MAX_PRODUCTS } from '../../domain/product-group'
import { ProductGroupRepository } from '../../domain/product-group.repository'
import { ProductRepository } from '../../domain/product.repository'

/** Limites das colunas (iguais aos do DTO de criação) */
const SLUG_MAX = 120
const SKU_MAX = 60
const NAME_MAX = 160
const MAX_ATTEMPTS = 50

/**
 * "Duplicar anúncio": cria um produto novo igual ao original (textos, preços, fotos, medidas,
 * detalhes e itens do kit, modelo) para a dona só ajustar o que muda.
 * A cópia nasce OCULTA e com estoque 0: não aparece na loja antes de ser revisada.
 */
@Injectable()
export class DuplicateProductUseCase implements UseCase<string, Product> {
  constructor(
    private readonly products: ProductRepository,
    private readonly groups: ProductGroupRepository,
    private readonly compositions: KitCompositionRepository,
    private readonly events: IntegrationEvents,
  ) {}

  async execute(id: string) {
    const source = await this.products.findById(id)
    if (!source) throw new ProductNotFoundError()

    const { id: _id, stock: _stock, reserved: _reserved, createdAt: _c, updatedAt: _u, ...details } = source.toSnapshot()
    const { slug, sku } = await this.freeSlugAndSku(source.slug, source.sku)
    const copy = Product.create({
      ...details,
      slug,
      sku,
      name: withSuffix(source.name, ' (cópia)', NAME_MAX),
      gallery: [...details.gallery],
      kit: details.kit ? { ...details.kit, perks: [...details.kit.perks] } : null,
      isActive: false,
    })
    await this.products.save(copy)

    await Promise.all([this.copyKitItems(source.id, copy.id), this.joinSameModel(source.id, copy.id)])
    await this.events.publish('product.created', copy.id)
    return copy
  }

  /** `slug-copia`, `slug-copia-2`... e `SKU-COPIA`, `SKU-COPIA-2`... (o primeiro par livre) */
  private async freeSlugAndSku(slug: string, sku: string) {
    for (let n = 1; n <= MAX_ATTEMPTS; n++) {
      const tail = n === 1 ? '' : `-${n}`
      const candidate = {
        slug: withSuffix(slug, `-copia${tail}`, SLUG_MAX),
        sku: withSuffix(sku, `-COPIA${tail}`, SKU_MAX),
      }
      const taken = await this.products.findTakenUniqueFields(candidate.slug, candidate.sku)
      if (!taken.slug && !taken.sku) return candidate
    }
    throw new Error('Não foi possível gerar um slug/SKU livre para a cópia')
  }

  private async copyKitItems(sourceId: string, copyId: string) {
    const composition = (await this.compositions.findByKitIds([sourceId])).get(sourceId)
    if (!composition || composition.isEmpty) return
    await this.compositions.replace(
      KitComposition.define(
        copyId,
        composition.components.map(({ quantity, productId, groupId }) => ({ quantity, productId, groupId })),
      ),
    )
  }

  /** Cópia de uma cor (ex.: Rotineira Preta) entra no mesmo modelo: é só trocar a cor e ativar. */
  private async joinSameModel(sourceId: string, copyId: string) {
    const groupId = (await this.groups.groupIdsOf([sourceId])).get(sourceId)
    if (!groupId) return
    const group = await this.groups.findById(groupId)
    if (!group || group.productIds.length >= GROUP_MAX_PRODUCTS) return
    group.update(group.name, [...group.productIds, copyId])
    await this.groups.save(group)
  }
}

/** Acrescenta o sufixo cortando o fim do texto se passar do limite. */
function withSuffix(text: string, suffix: string, max: number) {
  return text.slice(0, max - suffix.length).replace(/-+$/, '') + suffix
}
