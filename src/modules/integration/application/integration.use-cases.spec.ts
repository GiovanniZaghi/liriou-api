import { Product, type ProductProps } from '../../products/domain/product'
import { ProductCategory } from '../../products/domain/product-category'
import type { ProductRepository } from '../../products/domain/product.repository'
import type { StockMovement } from '../../products/domain/stock-movement'
import { IdempotencyKeyRequiredError, IdempotencyKeyReusedError } from '../domain/errors'
import { DEFAULT_SETTINGS } from '../domain/integration-settings'
import type { IdempotencyBegin, IdempotencyStore, IntegrationSettingsRepository, SecretBox, WebhookDeliveryRepository, WebhookRequest, WebhookSender } from '../domain/ports'
import { verifyWebhookSignature } from '../domain/webhook-signature'
import { WebhookDelivery } from '../domain/webhook-delivery'
import { SyncStockUseCase } from './integration.use-cases'
import type { IntegrationProductView, IntegrationReadModel } from './read-model'
import { WebhookDispatcher } from './webhook-dispatcher'

const product = (id: string, sku: string, stock: number, reserved = 0) =>
  Product.restore({
    id, slug: id, sku, name: id, description: '', category: ProductCategory.ACESSORIO, priceCents: 2990,
    compareAtPriceCents: null, colorName: null, colorHex: null, badge: null, imageUrl: '/x.jpg', hoverImageUrl: null,
    gallery: [], kit: null, stock, reserved, minStock: 0, isActive: true, sortOrder: 0, weightGrams: 100, lengthCm: 16,
    widthCm: 11, heightCm: 4, createdAt: new Date(), updatedAt: new Date(),
  } as ProductProps)

/** Idempotência em memória com as mesmas regras da tabela */
class MemoryIdempotency implements IdempotencyStore {
  rows = new Map<string, { hash: string; status: number | null; body: unknown }>()
  async begin(apiKeyId: string, key: string, requestHash: string): Promise<IdempotencyBegin> {
    const id = `${apiKeyId}:${key}`
    const row = this.rows.get(id)
    if (!row) {
      this.rows.set(id, { hash: requestHash, status: null, body: null })
      return { state: 'new' }
    }
    if (row.hash !== requestHash) return { state: 'mismatch' }
    if (row.status === null) return { state: 'in_progress' }
    return { state: 'replay', statusCode: row.status, body: structuredClone(row.body) }
  }
  async complete(apiKeyId: string, key: string, statusCode: number, body: unknown) {
    Object.assign(this.rows.get(`${apiKeyId}:${key}`)!, { status: statusCode, body: structuredClone(body) })
  }
  async abort(apiKeyId: string, key: string) {
    this.rows.delete(`${apiKeyId}:${key}`)
  }
  async purgeBefore() {}
}

function stockSetup() {
  const products = new Map([
    ['rosa', product('rosa', 'SCR-ROSA', 10, 2)],
    ['azul', product('azul', 'SCR-AZUL', 4)],
  ])
  const movements: StockMovement[] = []
  const repo = {
    changeStock: async (id: string, change: (p: Product) => StockMovement | null) => {
      const p = products.get(id)!
      const movement = change(p)
      if (movement) movements.push(movement)
      return { product: p, movement }
    },
  } as unknown as ProductRepository
  const view = (sku: string): IntegrationProductView | null => {
    if (sku === 'KIT-NOITE') return { id: 'kit', sku, isKit: true, stock: { onHand: 3, reserved: 0, available: 3 } } as IntegrationProductView
    const p = [...products.values()].find((x) => x.sku === sku)
    return p ? ({ id: p.id, sku: p.sku, isKit: false } as IntegrationProductView) : null
  }
  const read = { productBySku: async (sku: string) => view(sku) } as unknown as IntegrationReadModel
  const idempotency = new MemoryIdempotency()
  const useCase = new SyncStockUseCase(repo, read, idempotency)
  return { useCase, products, movements, idempotency }
}

describe('PUT /stock', () => {
  const items = [
    { sku: 'SCR-ROSA', quantity: 15 },
    { sku: 'SCR-AZUL', quantity: 4 },
    { sku: 'NAO-EXISTE', quantity: 1 },
    { sku: 'KIT-NOITE', quantity: 9 },
  ]

  it('saldo absoluto item a item: reservas continuam valendo; um SKU com problema não derruba os outros', async () => {
    const { useCase, products, movements } = stockSetup()
    const { statusCode, body } = await useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'a1', items })
    expect(statusCode).toBe(200)
    expect(body.results).toEqual([
      { sku: 'SCR-ROSA', status: 'updated', onHand: 15, available: 13 },
      { sku: 'SCR-AZUL', status: 'unchanged', onHand: 4, available: 4 },
      { sku: 'NAO-EXISTE', status: 'not_found' },
      { sku: 'KIT-NOITE', status: 'is_kit', onHand: 3, available: 3 },
    ])
    expect(products.get('rosa')!.reserved).toBe(2)
    expect(movements).toHaveLength(1)
    expect(movements[0]).toMatchObject({ type: 'ajuste', quantity: 5, balanceAfter: 15, reason: 'Ajuste pelo Synk' })
  })

  it('a mesma Idempotency-Key devolve a resposta original sem aplicar de novo', async () => {
    const { useCase, products, movements } = stockSetup()
    const first = await useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'a1', items })
    // Alguém vendeu no meio: repetir a requisição não pode "desfazer" a venda reaplicando o saldo
    products.get('rosa')!.sellReserved(2)
    const again = await useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'a1', items })
    expect(again.replayed).toBe(true)
    expect(again.body).toEqual(first.body)
    expect(products.get('rosa')!.stock).toBe(13)
    expect(movements.filter((m) => m.type === 'ajuste')).toHaveLength(1)
  })

  it('a mesma chave com outro corpo é recusada; outra chave de API não colide', async () => {
    const { useCase } = stockSetup()
    await useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'a1', items })
    await expect(useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'a1', items: [{ sku: 'SCR-ROSA', quantity: 1 }] })).rejects.toBeInstanceOf(
      IdempotencyKeyReusedError,
    )
    const other = await useCase.execute({ apiKeyId: 'k2', idempotencyKey: 'a1', items: [{ sku: 'SCR-ROSA', quantity: 1 }] })
    expect(other.replayed).toBe(false)
  })

  it('exige Idempotency-Key', async () => {
    const { useCase } = stockSetup()
    await expect(useCase.execute({ apiKeyId: 'k1', idempotencyKey: undefined, items })).rejects.toBeInstanceOf(IdempotencyKeyRequiredError)
  })

  it('erro inesperado libera a chave para o ERP tentar de novo', async () => {
    const { useCase, idempotency } = stockSetup()
    const broken = new SyncStockUseCase(
      { changeStock: async () => Promise.reject(new Error('banco fora')) } as unknown as ProductRepository,
      { productBySku: async () => ({ id: 'rosa', sku: 'SCR-ROSA', isKit: false }) } as unknown as IntegrationReadModel,
      idempotency,
    )
    await expect(broken.execute({ apiKeyId: 'k1', idempotencyKey: 'b1', items })).rejects.toThrow('banco fora')
    expect(idempotency.rows.has('k1:b1')).toBe(false)
    await expect(useCase.execute({ apiKeyId: 'k1', idempotencyKey: 'b1', items })).resolves.toMatchObject({ replayed: false })
  })
})

describe('WebhookDispatcher', () => {
  function setup(statusCodes: number[]) {
    const sent: WebhookRequest[] = []
    const sender: WebhookSender = {
      send: async (req) => {
        sent.push(req)
        const statusCode = statusCodes.shift() ?? 200
        return { statusCode, error: statusCode < 300 ? null : `HTTP ${statusCode}` }
      },
    }
    const secrets: SecretBox = { isConfigured: true, encrypt: (s) => `enc:${s}`, decrypt: (s) => s.slice(4) }
    const settings = {
      get: async () => ({ ...DEFAULT_SETTINGS, webhookUrl: 'https://synk.example/hooks/liriou', webhookSecretEncrypted: 'enc:segredo-do-synk-1234' }),
    } as unknown as IntegrationSettingsRepository
    const saved: WebhookDelivery[] = []
    const deliveries = { save: async (d: WebhookDelivery) => void saved.push(d) } as unknown as WebhookDeliveryRepository
    let version = 1
    const read = { orderById: async (id: string) => ({ id, number: '1024', status: 'pago', version: version++ }) } as unknown as IntegrationReadModel
    const dispatcher = new WebhookDispatcher(deliveries, settings, secrets, sender, read)
    return { dispatcher, sent }
  }

  it('manda os cabeçalhos do contrato com a assinatura sobre o corpo cru', async () => {
    const { dispatcher, sent } = setup([200])
    const d = WebhookDelivery.enqueue('order.paid', 'o1')
    const outcome = await dispatcher.deliver(d)

    expect(outcome.delivered).toBe(true)
    const [req] = sent
    expect(req.url).toBe('https://synk.example/hooks/liriou')
    expect(req.timeoutMs).toBe(10_000)
    expect(req.headers['X-Liriou-Event']).toBe('order.paid')
    expect(req.headers['X-Liriou-Delivery']).toBe(d.id)
    const body = JSON.parse(req.body)
    expect(body).toMatchObject({ id: d.id, event: 'order.paid', data: { id: 'o1', number: '1024' } })
    expect(
      verifyWebhookSignature({
        secret: 'segredo-do-synk-1234',
        timestamp: req.headers['X-Liriou-Timestamp'],
        rawBody: req.body,
        signature: req.headers['X-Liriou-Signature'],
      }),
    ).toBe(true)
  })

  it('nova tentativa repete o mesmo id e o mesmo corpo', async () => {
    const { dispatcher, sent } = setup([503, 200])
    const d = WebhookDelivery.enqueue('order.paid', 'o1')
    expect((await dispatcher.deliver(d)).delivered).toBe(false)
    expect((await dispatcher.deliver(d)).delivered).toBe(true)
    expect(sent[0].body).toBe(sent[1].body)
    expect(sent[0].headers['X-Liriou-Delivery']).toBe(sent[1].headers['X-Liriou-Delivery'])
  })
})
