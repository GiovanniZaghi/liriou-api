import type { KitComposition } from './kit-composition'

export abstract class KitCompositionRepository {
  /** Composição de cada kit pedido (kits sem composição não aparecem no mapa) */
  abstract findByKitIds(kitIds: string[]): Promise<Map<string, KitComposition>>
  /** Substitui a composição inteira do kit */
  abstract replace(composition: KitComposition): Promise<void>
}
