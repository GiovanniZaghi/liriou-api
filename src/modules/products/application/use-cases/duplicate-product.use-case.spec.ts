import { KitComposition } from '../../domain/kit-composition'
import type { KitCompositionRepository } from '../../domain/kit-composition.repository'
import { Product, type ProductDetails } from '../../domain/product'
import { ProductNotFoundError } from '../../domain/product.errors'
import { ProductCategory } from '../../domain/product-category'
import { ProductGroup } from '../../domain/product-group'
import type { ProductGroupRepository } from '../../domain/product-group.repository'
import type { ProductRepository } from '../../domain/product.repository'
import { StockMovementType } from '../../domain/stock-movement'
import { DuplicateProductUseCase } from './duplicate-product.use-case'

const details = (over: Partial<ProductDetails> = {}): ProductDetails => ({
  slug: 'rotineira-preta',
  sku: 'ROT-PRETA',
  name: 'Rotineira Preta',
  description: 'Cetim para o dia a dia.',
  category: ProductCategory.SCRUNCHIE,
  priceCents: 1490,
  compareAtPriceCents: 1990,
  colorName: 'Preta',
  colorHex: '#1F1F1F',
  badge: 'Mais vendida',
  imageUrl: 'https://img/preta.png',
  hoverImageUrl: 'https://img/preta-2.png',
  gallery: ['https://img/preta-3.png'],
  kit: null,
  minStock: 3,
  isActive: true,
  sortOrder: 4,
  weightGrams: 40,
  lengthCm: 16,
  widthCm: 11,
  heightCm: 4,
  ...over,
})

function setup(products: Product[], groups: ProductGroup[] = [], compositions: KitComposition[] = []) {
  const saved = new Map(products.map((p) => [p.id, p]))
  const productRepo = {
    findById: async (id: string) => saved.get(id) ?? null,
    findTakenUniqueFields: async (slug: string, sku: string) => ({
      slug: [...saved.values()].some((p) => p.slug === slug),
      sku: [...saved.values()].some((p) => p.sku === sku),
    }),
    save: async (p: Product) => void saved.set(p.id, p),
  } as unknown as ProductRepository
  const groupRepo = {
    groupIdsOf: async (ids: string[]) => new Map(ids.map((id) => [id, groups.find((g) => g.productIds.includes(id))?.id ?? null])),
    findById: async (id: string) => groups.find((g) => g.id === id) ?? null,
    save: jest.fn(async () => {}),
  }
  const kitRepo = {
    findByKitIds: async (ids: string[]) => new Map(compositions.filter((c) => ids.includes(c.kitId)).map((c) => [c.kitId, c])),
    replace: jest.fn(async (_c: KitComposition) => {}),
  }
  const useCase = new DuplicateProductUseCase(
    productRepo,
    groupRepo as unknown as ProductGroupRepository,
    kitRepo as unknown as KitCompositionRepository,
    { publish: jest.fn(async () => {}) },
  )
  return { useCase, saved, groupRepo, kitRepo }
}

describe('DuplicateProductUseCase', () => {
  it('copia o anúncio inteiro, mas nasce oculto, sem estoque e com slug/SKU/nome de cópia', async () => {
    const source = Product.create(details())
    source.moveStock(StockMovementType.ENTRADA, 12)
    const { useCase } = setup([source])

    const copy = await useCase.execute(source.id)

    expect(copy.id).not.toBe(source.id)
    expect(copy.name).toBe('Rotineira Preta (cópia)')
    expect(copy.slug).toBe('rotineira-preta-copia')
    expect(copy.sku).toBe('ROT-PRETA-COPIA')
    expect(copy.isActive).toBe(false)
    expect(copy.stock).toBe(0)
    expect(copy.priceCents).toBe(1490)
    expect(copy.compareAtPriceCents).toBe(1990)
    expect(copy.gallery).toEqual(['https://img/preta-3.png'])
    expect(copy.hoverImageUrl).toBe('https://img/preta-2.png')
    expect(copy.colorHex).toBe('#1F1F1F')
    expect(copy.packageSize).toEqual(source.packageSize)
  })

  it('duplicar de novo gera -copia-2', async () => {
    const source = Product.create(details())
    const { useCase } = setup([source])
    await useCase.execute(source.id)
    const second = await useCase.execute(source.id)
    expect(second.slug).toBe('rotineira-preta-copia-2')
    expect(second.sku).toBe('ROT-PRETA-COPIA-2')
  })

  it('a cópia de uma cor entra no mesmo modelo', async () => {
    const source = Product.create(details())
    const group = ProductGroup.create('Rotineira', [source.id])
    const { useCase, groupRepo } = setup([source], [group])
    const copy = await useCase.execute(source.id)
    expect(group.productIds).toEqual([source.id, copy.id])
    expect(groupRepo.save).toHaveBeenCalledWith(group)
  })

  it('copia os itens do kit (novos ids) e os detalhes do kit', async () => {
    const piece = Product.create(details())
    const kit = Product.create(
      details({ slug: 'combo', sku: 'KIT-1', name: 'Combo', category: ProductCategory.KIT, kit: { tag: 'Combo', contents: '3 peças', perks: ['Brinde'], note: '' } }),
    )
    const composition = KitComposition.define(kit.id, [
      { quantity: 1, productId: piece.id, groupId: null },
      { quantity: 2, productId: null, groupId: '0b6f3a52-6a8f-4a39-9f3e-6c4f1b2a7d10' },
    ])
    const { useCase, kitRepo } = setup([piece, kit], [], [composition])

    const copy = await useCase.execute(kit.id)

    expect(copy.kit).toEqual(kit.kit)
    const replaced = kitRepo.replace.mock.calls[0][0]
    expect(replaced.kitId).toBe(copy.id)
    expect(replaced.components.map(({ quantity, productId, groupId }) => ({ quantity, productId, groupId }))).toEqual(
      composition.components.map(({ quantity, productId, groupId }) => ({ quantity, productId, groupId })),
    )
    expect(replaced.components[0].id).not.toBe(composition.components[0].id)
  })

  it('produto inexistente', async () => {
    const { useCase } = setup([])
    await expect(useCase.execute('5f0c8a0e-0000-4000-8000-000000000000')).rejects.toBeInstanceOf(ProductNotFoundError)
  })
})
