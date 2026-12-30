import { randomUUID } from 'node:crypto'
import { ValidationError } from '../../../shared/domain/domain-error'

export const KIT_MAX_COMPONENTS = 10
export const KIT_MAX_COMPONENT_QTY = 10
export const KIT_MAX_UNITS = 20

/**
 * Uma parte do kit:
 * - fixa: `productId` (ex.: 1 Rotineira Preta);
 * - escolha: `groupId` (ex.: 3 Rotineiras, a cliente escolhe as cores do modelo).
 */
export interface KitComponent {
  id: string
  quantity: number
  productId: string | null
  groupId: string | null
}

export type KitComponentInput = Omit<KitComponent, 'id'> & { id?: string }

/** Cor escolhida pela cliente: uma entrada por unidade (3 unidades = 3 entradas, cores podem repetir) */
export interface KitSelection {
  componentId: string
  productId: string
}

/** O que vai dentro de 1 kit, já com as escolhas aplicadas */
export interface KitContentLine {
  componentId: string
  productId: string
  quantity: number
  /** true = cor escolhida pela cliente */
  chosen: boolean
}

export class KitSelectionError extends ValidationError {
  constructor(message: string) {
    super({ selections: message }, message)
  }
}

/** Composição de um kit (o kit em si é um produto da categoria "kit", com preço e estoque próprios). */
export class KitComposition {
  private constructor(
    readonly kitId: string,
    private readonly items: KitComponent[],
  ) {}

  static define(kitId: string, input: KitComponentInput[]): KitComposition {
    const components = input.map((c) => ({
      id: c.id ?? randomUUID(),
      quantity: c.quantity,
      productId: c.productId || null,
      groupId: c.groupId || null,
    }))
    const errors: Record<string, string> = {}
    if (components.length > KIT_MAX_COMPONENTS) errors.components = `No máximo ${KIT_MAX_COMPONENTS} itens no kit`
    for (const [i, c] of components.entries()) {
      if (!Number.isInteger(c.quantity) || c.quantity < 1 || c.quantity > KIT_MAX_COMPONENT_QTY) {
        errors[`components.${i}.quantity`] = `Quantidade de 1 a ${KIT_MAX_COMPONENT_QTY}`
      }
      if (!c.productId === !c.groupId) errors[`components.${i}`] = 'Escolha um produto ou um modelo'
      if (c.productId === kitId) errors[`components.${i}`] = 'O kit não pode conter ele mesmo'
    }
    const fixed = components.filter((c) => c.productId).map((c) => c.productId)
    if (new Set(fixed).size !== fixed.length) errors.components = 'Produto repetido no kit: aumente a quantidade numa linha só'
    const units = components.reduce((s, c) => s + (Number.isInteger(c.quantity) ? c.quantity : 0), 0)
    if (units > KIT_MAX_UNITS) errors.components = `No máximo ${KIT_MAX_UNITS} peças no kit`
    if (Object.keys(errors).length) throw new ValidationError(errors)
    return new KitComposition(kitId, components)
  }

  static restore(kitId: string, components: KitComponent[]): KitComposition {
    return new KitComposition(kitId, components)
  }

  get components(): readonly KitComponent[] { return this.items }
  get isEmpty() { return this.items.length === 0 }
  /** A cliente precisa escolher cores? */
  get hasChoices() { return this.items.some((c) => c.groupId) }
  get productIds() { return this.items.flatMap((c) => (c.productId ? [c.productId] : [])) }
  get groupIds() { return this.items.flatMap((c) => (c.groupId ? [c.groupId] : [])) }

  /**
   * Aplica as escolhas da cliente e devolve o conteúdo de 1 kit.
   * Cada parte "escolha" precisa de exatamente `quantity` cores, todas do modelo daquela parte.
   */
  resolve(selections: readonly KitSelection[], groupOf: (productId: string) => string | null): KitContentLine[] {
    const choices = new Map(this.items.filter((c) => c.groupId).map((c) => [c.id, c]))
    for (const s of selections) {
      const component = choices.get(s.componentId)
      if (!component) throw new KitSelectionError('Escolha de cor inválida para este kit. Abra o kit e escolha de novo.')
      if (groupOf(s.productId) !== component.groupId) throw new KitSelectionError('Uma das cores escolhidas não faz parte deste kit.')
    }

    const lines: KitContentLine[] = []
    for (const c of this.items) {
      if (c.productId) {
        lines.push({ componentId: c.id, productId: c.productId, quantity: c.quantity, chosen: false })
        continue
      }
      const picked = selections.filter((s) => s.componentId === c.id)
      if (picked.length !== c.quantity) {
        throw new KitSelectionError(`Escolha ${c.quantity} ${c.quantity === 1 ? 'cor' : 'cores'} para completar o kit.`)
      }
      const counts = new Map<string, number>()
      for (const s of picked) counts.set(s.productId, (counts.get(s.productId) ?? 0) + 1)
      for (const [productId, quantity] of counts) lines.push({ componentId: c.id, productId, quantity, chosen: true })
    }
    return lines
  }
}

/** Escolhas em ordem estável: a mesma combinação de cores sempre gera a mesma linha na sacola. */
export function normalizeSelections(selections: readonly KitSelection[]): KitSelection[] {
  return [...selections]
    .map(({ componentId, productId }) => ({ componentId, productId }))
    .sort((a, b) => a.componentId.localeCompare(b.componentId) || a.productId.localeCompare(b.productId))
}

/**
 * Quantos kits dá para montar com o estoque das peças (o kit não tem saldo próprio).
 * Peça fixa: saldo ÷ quantidade. Parte "a cliente escolhe": soma das cores do modelo ÷ quantidade.
 * `quantityOf` decide qual saldo contar (disponível para a vitrine, físico para o ERP).
 */
export function buildableKits(
  composition: KitComposition,
  quantityOf: (productId: string) => number,
  optionIdsOf: (groupId: string) => readonly string[],
): number {
  if (composition.isEmpty) return 0
  return Math.min(
    ...composition.components.map((c) => {
      const units = c.productId
        ? quantityOf(c.productId)
        : optionIdsOf(c.groupId!).reduce((sum, id) => sum + quantityOf(id), 0)
      return Math.floor(Math.max(0, units) / c.quantity)
    }),
  )
}
