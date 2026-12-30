import { AsyncLocalStorage } from 'node:async_hooks'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource, EntityManager } from 'typeorm'
import { TransactionRunner } from '../../application/transaction'

const storage = new AsyncLocalStorage<EntityManager>()

/**
 * Conexão a usar agora: a da transação aberta por `TransactionRunner.run`, ou a padrão.
 * Repositórios que precisam participar da transação pegam o manager por aqui.
 */
export function currentManager(dataSource: DataSource): EntityManager {
  return storage.getStore() ?? dataSource.manager
}

/** true dentro de `TransactionRunner.run` (locks `FOR UPDATE` só fazem sentido aí). */
export function inTransaction(): boolean {
  return storage.getStore() !== undefined
}

@Injectable()
export class TypeOrmTransactionRunner extends TransactionRunner {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super()
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (storage.getStore()) return work()
    return this.dataSource.transaction((em) => storage.run(em, work))
  }
}
