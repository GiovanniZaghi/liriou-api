/**
 * Porta para rodar várias gravações numa transação só (pedido + estoque + fila de webhooks).
 * Os repositórios participam sozinhos da transação em andamento; quem chama não passa conexão.
 * Chamadas aninhadas reaproveitam a transação de fora.
 */
export abstract class TransactionRunner {
  abstract run<T>(work: () => Promise<T>): Promise<T>
}
