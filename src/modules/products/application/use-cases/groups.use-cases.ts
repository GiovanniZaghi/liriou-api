import { Injectable } from '@nestjs/common'
import { ValidationError } from '../../../../shared/domain/domain-error'
import type { UseCase } from '../../../../shared/application/use-case'
import { ProductCategory } from '../../domain/product-category'
import { ProductGroup } from '../../domain/product-group'
import { ProductGroupNameTakenError, ProductGroupNotFoundError } from '../../domain/product-group.errors'
import { ProductGroupRepository } from '../../domain/product-group.repository'
import { ProductRepository } from '../../domain/product.repository'

@Injectable()
export class ListProductGroupsUseCase implements UseCase<void, ProductGroup[]> {
  constructor(private readonly groups: ProductGroupRepository) {}

  execute() {
    return this.groups.list()
  }
}

export interface SaveProductGroupInput {
  /** Sem id = modelo novo */
  id?: string
  name: string
  productIds: string[]
}

/** Cria/edita um modelo e define as cores dele. Kits não entram em modelo (têm card próprio). */
@Injectable()
export class SaveProductGroupUseCase implements UseCase<SaveProductGroupInput, ProductGroup> {
  constructor(
    private readonly groups: ProductGroupRepository,
    private readonly products: ProductRepository,
  ) {}

  async execute({ id, name, productIds }: SaveProductGroupInput) {
    const group = id ? await this.groups.findById(id) : null
    if (id && !group) throw new ProductGroupNotFoundError()
    const target = group ?? ProductGroup.create(name, productIds)
    if (group) group.update(name, productIds)

    const found = await this.products.findByIds([...target.productIds])
    if (found.length !== target.productIds.length) throw new ValidationError({ productIds: 'Alguma cor escolhida não existe mais' })
    if (found.some((p) => p.category === ProductCategory.KIT)) {
      throw new ValidationError({ productIds: 'Kits não entram em modelo: eles têm card próprio na vitrine' })
    }
    if (await this.groups.slugTaken(target.slug, target.id)) throw new ProductGroupNameTakenError()

    await this.groups.save(target)
    return (await this.groups.findById(target.id))!
  }
}

@Injectable()
export class DeleteProductGroupUseCase implements UseCase<string, void> {
  constructor(private readonly groups: ProductGroupRepository) {}

  async execute(id: string) {
    if (!(await this.groups.findById(id))) throw new ProductGroupNotFoundError()
    await this.groups.delete(id)
  }
}
