import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { KitComposition, type KitComponent } from '../../domain/kit-composition'
import { KitCompositionRepository } from '../../domain/kit-composition.repository'

@Injectable()
export class SqlKitCompositionRepository extends KitCompositionRepository {
  constructor(@InjectDataSource() private readonly db: DataSource) {
    super()
  }

  async findByKitIds(kitIds: string[]) {
    const result = new Map<string, KitComposition>()
    if (!kitIds.length) return result
    const rows: { id: string; kit_id: string; quantity: number; product_id: string | null; group_id: string | null }[] =
      await this.db.query(
        `SELECT id, kit_id, quantity, product_id, group_id FROM kit_components
          WHERE kit_id = ANY($1::uuid[]) ORDER BY kit_id, position`,
        [kitIds],
      )
    const byKit = new Map<string, KitComponent[]>()
    for (const r of rows) {
      const list = byKit.get(r.kit_id) ?? []
      list.push({ id: r.id, quantity: Number(r.quantity), productId: r.product_id, groupId: r.group_id })
      byKit.set(r.kit_id, list)
    }
    for (const [kitId, components] of byKit) result.set(kitId, KitComposition.restore(kitId, components))
    return result
  }

  async replace(composition: KitComposition) {
    await this.db.transaction(async (em) => {
      await em.query(`DELETE FROM kit_components WHERE kit_id = $1`, [composition.kitId])
      for (const [position, c] of composition.components.entries()) {
        await em.query(
          `INSERT INTO kit_components (id, kit_id, position, quantity, product_id, group_id) VALUES ($1, $2, $3, $4, $5, $6)`,
          [c.id, composition.kitId, position, c.quantity, c.productId, c.groupId],
        )
      }
    })
  }
}
