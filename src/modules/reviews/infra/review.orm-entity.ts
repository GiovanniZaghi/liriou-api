import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { ReviewStatus } from '../domain/review'

@Entity({ name: 'order_reviews' })
export class ReviewOrmEntity {
  @PrimaryColumn('uuid')
  id: string

  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string

  @Column({ type: 'smallint' })
  rating: number

  @Column({ type: 'varchar', length: 400, nullable: true })
  comment: string | null

  @Column({ type: 'varchar', length: 20 })
  status: ReviewStatus

  @Column({ type: 'timestamptz', name: 'moderated_at', nullable: true })
  moderatedAt: Date | null

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date
}
