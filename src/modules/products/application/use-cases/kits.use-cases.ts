import { Injectable } from '@nestjs/common'
import { ValidationError } from '../../../../shared/domain/domain-error'
import type { UseCase } from '../../../../shared/application/use-case'
import { KitComposition, type KitComponentInput } from '../../domain/kit-composition'
import { KitCompositionRepository } from '../../domain/kit-composition.repository'
import { ProductCategory } from '../../domain/product-category'
import { ProductGroupRepository } from '../../domain/product-group.repository'
import { ProductNotFoundError } from '../../domain/product.errors'
import { ProductRepository } from '../../domain/product.repository'

/** Composição do kit (vazia = kit ainda sem itens estruturados) */
@Injectable()
export class GetKitCompositionUseCase implements UseCase<string, KitComposition> {
  constructor(
    private readonly products: ProductRepository,
    private readonly compositions: KitCompositionRepository,
  ) {}

  async execute(kitId: string) {
    if (!(await this.products.findById(kitId))) throw new ProductNotFoundError()
    return (await this.compositions.findByKitIds([kitId])).get(kitId) ?? KitComposition.restore(kitId, [])
  }
}

/**
 * Monta o kit: itens fixos (produto) e/ou partes em que a cliente escolhe a cor (modelo).
 * Só produtos da categoria "kit" têm composição; um kit não pode conter outro kit.
 */
@Injectable()
export class SaveKitCompositionUseCase implements UseCase<{ kitId: string; components: KitComponentInput[] }, KitComposition> {
  constructor(
    private readonly products: ProductRepository,
    private readonly groups: ProductGroupRepository,
    private readonly compositions: KitCompositionRepository,
  ) {}

  async execute({ kitId, components }: { kitId: string; components: KitComponentInput[] }) {
    const kit = await this.products.findById(kitId)
    if (!kit) throw new ProductNotFoundError()
    if (kit.category !== ProductCategory.KIT) throw new ValidationError({ components: 'Só produtos da categoria "Kit" têm itens' })

    const composition = KitComposition.define(kitId, components)

    const fixed = await this.products.findByIds(composition.productIds)
    if (fixed.length !== new Set(composition.productIds).size) throw new ValidationError({ components: 'Algum produto do kit não existe mais' })
    if (fixed.some((p) => p.category === ProductCategory.KIT)) throw new ValidationError({ components: 'Um kit não pode conter outro kit' })

    if (composition.groupIds.length) {
      const known = new Set((await this.groups.list()).map((g) => g.id))
      if (composition.groupIds.some((id) => !known.has(id))) throw new ValidationError({ components: 'Algum modelo do kit não existe mais' })
    }

    await this.compositions.replace(composition)
    return composition
  }
}
