import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { ProductGroup } from '../../domain/product-group'
import { ProductGroupRepository } from '../../domain/product-group.repository'

interface GroupRow {
  id: string
  slug: string
  name: string
  product_ids: string[] | null
  created_at: Date
  updated_at: Date
}

/** Cores do modelo na ordem da vitrine (sort_order do produto), só produtos não excluídos. */
const SELECT = `
  SELECT g.id, g.slug, g.name, g.created_at, g.updated_at,
         (SELECT array_agg(p.id ORDER BY p.sort_order, p.name) FROM products p
           WHERE p.group_id = g.id AND p.deleted_at IS NULL) AS product_ids
    FROM product_groups g`

const toDomain = (r: GroupRow) =>
  ProductGroup.restore({
    id: r.id,
    slug: r.slug,
    name: r.name,
    productIds: r.product_ids ?? [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  })

@Injectable()
export class SqlProductGroupRepository extends ProductGroupRepository {
  constructor(@InjectDataSource() private readonly db: DataSource) {
    super()
  }

  async list() {
    const rows: GroupRow[] = await this.db.query(`${SELECT} ORDER BY g.name`)
    return rows.map(toDomain)
  }

  async findById(id: string) {
    const [row]: GroupRow[] = await this.db.query(`${SELECT} WHERE g.id = $1`, [id])
    return row ? toDomain(row) : null
  }

  async slugTaken(slug: string, ignoreId?: string) {
    const [row] = await this.db.query(`SELECT 1 FROM product_groups WHERE slug = $1 AND id <> COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000')`, [
      slug,
      ignoreId ?? null,
    ])
    return Boolean(row)
  }

  async save(group: ProductGroup) {
    await this.db.transaction(async (em) => {
      await em.query(
        `INSERT INTO product_groups (id, slug, name, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, updated_at = EXCLUDED.updated_at`,
        [group.id, group.slug, group.name, group.createdAt, group.updatedAt],
      )
      await em.query(`UPDATE products SET group_id = NULL WHERE group_id = $1 AND NOT (id = ANY($2::uuid[]))`, [group.id, group.productIds])
      // Um produto só fica em um modelo: entrar aqui tira ele do anterior
      await em.query(`UPDATE products SET group_id = $1 WHERE id = ANY($2::uuid[])`, [group.id, group.productIds])
    })
  }

  async delete(id: string) {
    await this.db.query(`DELETE FROM product_groups WHERE id = $1`, [id])
  }

  async groupIdsOf(productIds: string[]) {
    if (!productIds.length) return new Map<string, string | null>()
    const rows: { id: string; group_id: string | null }[] = await this.db.query(
      `SELECT id, group_id FROM products WHERE id = ANY($1::uuid[])`,
      [productIds],
    )
    return new Map(rows.map((r) => [r.id, r.group_id]))
  }
}
