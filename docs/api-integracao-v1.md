# API de integração Líriou · v1

Contrato entre a loja Líriou e sistemas de gestão (ERP). O primeiro a integrar é o Synk.

- O ERP consulta produtos e pedidos.
- O ERP atualiza o estoque, os dados comerciais dos produtos e a nota fiscal e o envio dos pedidos.
- A Líriou avisa o ERP por webhook quando algo muda.

Mudanças nesta versão só **acrescentam** campos ou eventos. Nada é renomeado nem removido. Trate campos desconhecidos como ignoráveis.

---

## 1. Acesso

| | |
|---|---|
| URL base (produção) | `https://liriou-api-production-34c2f684.up.railway.app/api/v1/integration/v1` |
| Autenticação | `Authorization: Bearer lir_live_…` |
| Formato | JSON UTF-8 (`Content-Type: application/json`) |
| Limite | 120 requisições por minuto por chave (acima disso: `429 RATE_LIMITED`) |

A chave é gerada no painel da Líriou, em **Configurações › Integrações › Gerar chave**.
- Ela aparece **uma única vez**. A Líriou guarda só o hash SHA-256 e não consegue recuperá-la depois.
- Se a chave for perdida ou vazar, revogue-a no mesmo lugar e gere outra. A revogação vale na hora.
- Chave ausente, inválida ou revogada devolve `401 INVALID_API_KEY`.

```bash
curl https://…/api/v1/integration/v1/store \
  -H "Authorization: Bearer lir_live_XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

## 2. Convenções

- Os nomes dos campos são em **camelCase**.
- As datas são **ISO 8601 em UTC**, ex.: `"2026-12-30T02:28:11.542Z"`.
- Os valores em dinheiro são **strings em reais com 2 casas e ponto**, ex.: `"129.90"`. Na entrada, aceitamos até 2 casas (`"129"`, `"129.9"`).
- O peso é em **gramas** e as medidas em **centímetros**, sempre inteiros.
- O identificador do produto é o **SKU**. Cada cor é um produto com SKU próprio, e o SKU é único entre os produtos não excluídos. Na busca por SKU, maiúsculas e minúsculas não fazem diferença.
- O identificador do pedido é o `id` (UUID). O `number` (ex.: `"1008"`) é o número que a cliente vê.

### Paginação (listas)

| Parâmetro | Padrão | Regra |
|---|---|---|
| `page` | 1 | ≥ 1 |
| `limit` | 100 | 1 a 200 |
| `updatedSince` | — | ISO 8601. Só traz registros com `updatedAt >= updatedSince`, **incluindo os excluídos** (`deletedAt` preenchido) |

- A ordem é sempre `updatedAt` crescente e, no empate, `id`.
- A resposta tem o formato abaixo:

```json
{ "data": [ … ], "page": 1, "limit": 100, "total": 248 }
```

Para sincronizar por incremento, guarde o maior `updatedAt` recebido e use-o como `updatedSince` na próxima rodada. O limite é inclusivo, então o último registro pode vir repetido: trate a gravação como idempotente.

### Erros

Todo erro tem este formato:

```json
{ "error": { "code": "SKU_NOT_FOUND", "message": "Produto com SKU XYZ não encontrado" } }
```

Os erros de validação trazem também `fields`, com um campo e sua mensagem:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Use reais em texto com ponto e até 2 casas, ex.: \"129.90\"",
             "fields": { "price": "Use reais em texto com ponto e até 2 casas, ex.: \"129.90\"" } } }
```

| HTTP | `code` | Quando |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Corpo ou parâmetros inválidos. Detalhes em `fields` |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | `PUT /stock` sem o cabeçalho `Idempotency-Key` |
| 401 | `INVALID_API_KEY` | Chave ausente, inválida ou revogada |
| 404 | `SKU_NOT_FOUND` / `ORDER_NOT_FOUND` / `NOT_FOUND` | O registro não existe |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Outra requisição com a mesma `Idempotency-Key` ainda está sendo processada. Tente de novo em instantes |
| 422 | `IDEMPOTENCY_KEY_REUSED` | A mesma `Idempotency-Key` foi usada com um corpo diferente |
| 422 | `ENCRYPTION_NOT_CONFIGURED` | O servidor da Líriou ainda não está pronto para guardar o segredo do webhook. Avise a Líriou |
| 422 | `WEBHOOK_NOT_CONFIGURED` | `POST /webhook/test` sem um webhook cadastrado |
| 422 | outros | Regra de negócio. Ex.: preço "de" menor ou igual ao preço |
| 429 | `RATE_LIMITED` | Mais de 120 requisições por minuto |
| 500 | `INTERNAL_ERROR` | Falha inesperada. Pode tentar de novo |

---

## 3. Loja

### `GET /store`

```json
{ "name": "Líriou", "apiVersion": "1", "currency": "BRL", "stockManagedExternally": true }
```

Quando `stockManagedExternally` é `true`, o estoque é gerenciado pelo ERP (ver `PUT /settings`).

---

## 4. Produtos

### Formato do produto

```json
{
  "id": "775b01dd-7e68-408e-af56-cba21d414470",
  "sku": "KIT-NOI-PER",
  "name": "Kit Noite Perfeita (Touca + Scrunchie)",
  "description": "O ápice do ritual de alta performance noturna…",
  "price": "31.90",
  "compareAtPrice": "39.90",
  "active": true,
  "color": { "name": "Sálvia & Off-White", "hex": "#6A7B6C" },
  "group": null,
  "images": [
    { "url": "https://…/kit-noite.webp", "position": 1 },
    { "url": "https://…/touca-detalhe.webp", "position": 2 }
  ],
  "weightGrams": 250,
  "dimensionsCm": { "length": 20, "width": 15, "height": 8 },
  "stock": { "onHand": 2, "reserved": 0, "available": 2 },
  "isKit": true,
  "kitComponents": [
    { "sku": "CHAVEIRINHO-PRETO", "quantity": 1 },
    { "sku": "CHAVEIRINHO-BRANCA", "quantity": 2 }
  ],
  "createdAt": "2026-12-10T00:23:07.433Z",
  "updatedAt": "2026-12-30T02:28:11.935Z",
  "deletedAt": null
}
```

| Campo | Observação |
|---|---|
| `price` / `compareAtPrice` | Preço cobrado e preço "de" (riscado). `compareAtPrice` é `null` quando não há promoção |
| `active` | Visível na vitrine |
| `color` | Cor deste produto |
| `group` | Modelo ao qual a cor pertence (ex.: todas as cores do "Rotineira"). `null` se o produto não tem modelo |
| `images` | `position` 1 é a foto principal; as seguintes são a galeria |
| `stock.onHand` | Saldo físico |
| `stock.reserved` | Separado para pedidos que aguardam pagamento |
| `stock.available` | Vendável: `onHand − reserved`, nunca menor que 0 |
| `isKit` / `kitComponents` | Ver "Kits" abaixo |
| `deletedAt` | Preenchido quando o produto foi excluído. Só aparece na lista com `updatedSince` e no webhook `product.deleted` |

#### Kits

Um kit é montado com produtos que já existem, ex.: touca X + scrunchie Y.
- O kit **não tem estoque próprio**.
- Vender um kit baixa as peças.
- O estoque do kit é calculado: `available` = menor valor de `available da peça ÷ quantidade da peça` entre as peças.
- Nos kits, `onHand` e `reserved` são derivados da mesma conta.
- Quando a cliente escolhe a cor de uma das peças, essa peça vem assim:

```json
{ "sku": null, "quantity": 1, "group": { "id": "…", "name": "Rotineira" }, "options": ["ROT-ROSA", "ROT-AZUL"] }
```

O SKU da cor escolhida aparece no pedido, em `items[].kitComponents`.

### `GET /products`

Lista paginada (ver §2). Sem `updatedSince`, traz só os não excluídos.

```
GET /products?limit=200&updatedSince=2026-12-29T00:00:00Z
```

### `GET /products/:sku`

Devolve um produto não excluído. Se não existir: `404 SKU_NOT_FOUND`.

### `PATCH /products/:sku`

Atualiza os dados comerciais. Todos os campos são opcionais, e só os campos enviados mudam. Vale o último a gravar: a Líriou também pode editar esses campos no painel.

```json
{ "name": "Scrunchie Clássico Sálvia", "description": "…", "price": "31.90", "compareAtPrice": "39.90", "active": true }
```

- `name`: de 3 a 160 caracteres.
- `description`: até 5000 caracteres.
- `compareAtPrice: null` remove a promoção. Quando enviado, precisa ser **maior** que o preço.
- A resposta é o produto atualizado.
- Esta chamada **não** gera o webhook `product.updated`, para não voltar para quem fez a mudança.

Fotos, cor, modelo, medidas e o resto da vitrine são editados só na Líriou.

---

## 5. Estoque

### `PUT /stock`

Informa o **saldo físico absoluto** por SKU. A Líriou calcula a diferença, grava no histórico como "Ajuste pelo Synk" e mantém as reservas dos pedidos em aberto.

O cabeçalho **`Idempotency-Key` é obrigatório**:
- Use um valor único por lote, ex.: um UUID, com até 100 caracteres.
- Se a mesma chave for reenviada com o mesmo corpo em até 24 h, a resposta original volta **sem reaplicar nada**, com o cabeçalho `Idempotent-Replayed: true`.
- Se a mesma chave vier com outro corpo: `422 IDEMPOTENCY_KEY_REUSED`.

```http
PUT /stock
Idempotency-Key: 6f1c2d0e-8a1b-4c55-9d7e-1f0a2b3c4d5e

{ "items": [
    { "sku": "SCR-CLA-SAL", "quantity": 12 },
    { "sku": "KIT-NOI-PER", "quantity": 50 },
    { "sku": "NAO-EXISTE", "quantity": 3 }
] }
```

- Cada requisição aceita de 1 a 500 itens.
- `quantity` é um inteiro de 0 a 1.000.000.
- A resposta é sempre `200`, com o resultado de cada item:

```json
{ "results": [
    { "sku": "SCR-CLA-SAL", "status": "updated", "onHand": 12, "available": 10 },
    { "sku": "KIT-NOI-PER", "status": "is_kit", "onHand": 2, "available": 2 },
    { "sku": "NAO-EXISTE", "status": "not_found" }
] }
```

| `status` | Significado |
|---|---|
| `updated` | O saldo mudou |
| `unchanged` | O saldo já era esse. Nada foi gravado |
| `not_found` | O SKU não existe (ou foi excluído). Os outros itens seguem normalmente |
| `is_kit` | Kit não recebe saldo: o estoque vem das peças. Nada foi gravado |

O saldo pode ficar **menor que o reservado**, ex.: se uma peça quebrou. Nesse caso `available` fica 0, e a baixa do pedido pago não deixa o saldo negativo.

Esta chamada não gera o webhook `stock.changed`.

### Como as vendas da loja mexem no estoque

| Momento | Efeito |
|---|---|
| Pedido criado (aguardando pagamento) | **Reserva**: `reserved` sobe e `onHand` não muda. Não dá para comprar mais que o `available` |
| Pagamento confirmado | **Venda**: `onHand` e `reserved` descem |
| Pedido cancelado antes de pagar (desistência, prazo vencido) | **Liberação**: `reserved` desce |
| Pedido pago cancelado ou estornado | **Devolução**: `onHand` sobe |
| Itens trocados no painel | Ajusta só a diferença |

- Cada uma dessas mudanças gera o webhook `stock.changed` para cada produto afetado.
- Nos kits, as mudanças acontecem nas peças.
- Um pedido sem pagamento é cancelado automaticamente:
  - 1 h depois da criação sem pagamento iniciado (ou 1 h depois de um cartão recusado);
  - Pix: 30 min depois de vencer;
  - boleto: 4 dias depois de vencer.

  Antes de cancelar, a Líriou confere o pagamento no Mercado Pago.

---

## 6. Pedidos

### Formato do pedido

```json
{
  "id": "674cbaf7-cb01-47d6-b44b-462bc12e79c5",
  "number": "1008",
  "status": "pago",
  "createdAt": "2026-12-30T02:28:11.542Z",
  "paidAt": "2026-12-30T02:31:02.004Z",
  "cancelledAt": null,
  "updatedAt": "2026-12-30T02:40:11.781Z",
  "cancellation": null,
  "customer": { "name": "Ana Teste", "document": "52998224725", "email": "ana@teste.dev", "phone": "11987654321" },
  "shippingAddress": { "zipCode": "01001000", "street": "Praça da Sé", "number": "1", "complement": "",
                       "district": "Sé", "city": "São Paulo", "state": "SP" },
  "items": [
    { "sku": "CHAVEIRINHO-PRETO", "name": "Chaveirinho Preto", "quantity": 2, "unitPrice": "31.90", "total": "63.80",
      "isKit": false, "kitComponents": [] },
    { "sku": "KIT-NOI-PER", "name": "Kit Noite Perfeita", "quantity": 1, "unitPrice": "31.90", "total": "31.90",
      "isKit": true, "kitComponents": [ { "sku": "CHAVEIRINHO-PRETO", "name": "Chaveirinho Preto", "quantity": 1 },
                                        { "sku": "CHAVEIRINHO-BRANCA", "name": "Chaveirinho Branca", "quantity": 2 } ] }
  ],
  "subtotal": "95.70",
  "discount": "9.57",
  "coupon": { "code": "PRIMEIRACOMPRA" },
  "shipping": { "price": "18.40", "service": "PAC", "carrier": "Correios", "trackingCode": "AA123456789BR", "labelUrl": "https://…" },
  "total": "104.53",
  "payment": { "provider": "mercadopago", "method": "pix", "status": "approved", "externalId": "1234567890",
               "fee": null, "installments": 1 },
  "fulfillment": null
}
```

| Campo | Observação |
|---|---|
| `status` | `aguardando_pagamento`, `pago` ou `cancelado` |
| `cancellation` | Quando cancelado: `source` é `pagamento` (recusado ou estornado no gateway), `vencimento` (não pago no prazo) ou `painel` (cancelado pela loja), e `reason` é o motivo opcional |
| `customer.document` | CPF, só dígitos |
| `items[].kitComponents` | Peças que de fato saem do estoque, já com a cor escolhida. A quantidade é **por kit**: multiplique por `quantity` |
| `shipping` | Frete calculado pela Frenet. `trackingCode` vem da etiqueta da Frenet ou, se não houver, do que o ERP informou |
| `payment` | Último pagamento (o aprovado, se houver). `method` é `pix`, `credit_card` ou `boleto`. `status` é `pending`, `approved`, `rejected`, `cancelled` ou `refunded`. `fee` vem sempre `null` (ver §9) |
| `fulfillment` | Nota fiscal, envio e entrega informados pelo ERP (ver abaixo). `null` até a primeira informação |

### `GET /orders?status=pago`

Lista paginada (ver §2). `status` é opcional. O `updatedAt` do pedido muda também quando o envio ou a nota mudam.

### `GET /orders/:id`

Devolve um pedido. Se não existir: `404 ORDER_NOT_FOUND`.

### `POST /orders/:id/fulfillment`

Informa a nota fiscal, o envio e a entrega. Todos os blocos são opcionais e **cumulativos**:
- só os blocos e campos enviados mudam;
- o que já estava gravado continua.

A cliente vê esses dados em "Meus pedidos" (nota, transportadora, rastreio e entrega), e a loja vê no painel.

```json
{
  "invoice":  { "key": "35261212345678000190550010000001231000001234", "number": "123", "series": "1",
                "pdfUrl": "https://…/danfe.pdf", "issuedAt": "2026-12-30T10:00:00Z" },
  "shipment": { "carrier": "Correios", "trackingCode": "AA123456789BR", "trackingUrl": "https://…", "shippedAt": "2026-12-30T15:00:00Z" },
  "deliveredAt": "2027-01-03T14:20:00Z"
}
```

- `invoice.key` é obrigatório quando o bloco `invoice` é enviado e tem 44 dígitos.
- `deliveredAt: null` desfaz uma entrega informada.
- Um envio com `trackingCode` ou `shippedAt` marca o pedido como "Enviado" para a cliente.
- `deliveredAt` em um pedido pago marca o pedido como entregue.
- A resposta (`200`) é o pedido atualizado.
- Esta chamada não gera o webhook `order.updated`.

---

## 7. Webhooks (Líriou → ERP)

### `PUT /webhook`

Cadastra ou troca o endereço e o segredo usados para assinar os avisos.

```json
{ "url": "https://erp.exemplo.com/webhooks/liriou", "secret": "um-segredo-com-pelo-menos-16-caracteres" }
```

- A `url` precisa ser **https**.
- O `secret` tem de 16 a 256 caracteres. A Líriou guarda o segredo cifrado e não o devolve.
- Resposta:

```json
{ "url": "https://erp.exemplo.com/webhooks/liriou",
  "events": ["order.created","order.paid","order.cancelled","order.updated","product.created","product.updated","product.deleted","stock.changed","ping"] }
```

### `POST /webhook/test`

Envia um `ping` na hora e diz se ele foi entregue. Um ping que falha não entra na fila de novas tentativas.

```json
{ "id": "da11847a-f5fe-4e05-98e1-8084113f743e", "delivered": true, "statusCode": 200, "error": null }
```

### Eventos

| Evento | Quando | `data` |
|---|---|---|
| `order.created` | Pedido feito na loja | pedido |
| `order.paid` | Pagamento confirmado | pedido |
| `order.cancelled` | Cancelado (pagamento recusado ou estornado, prazo vencido, painel) | pedido |
| `order.updated` | Itens trocados ou entrega marcada no painel | pedido |
| `product.created` | Produto cadastrado ou copiado no painel | produto |
| `product.updated` | Produto editado no painel | produto |
| `product.deleted` | Produto excluído (`deletedAt` preenchido) | produto |
| `stock.changed` | Reserva, venda, liberação, devolução ou entrada/saída manual | produto (com `stock` atualizado) |
| `ping` | `POST /webhook/test` | `{ "message": "pong" }` |

As mudanças feitas **pela própria API** (`PATCH /products`, `PUT /stock`, `POST /fulfillment`) não geram aviso.

### Requisição enviada

```http
POST https://erp.exemplo.com/webhooks/liriou
Content-Type: application/json
User-Agent: Liriou-Webhooks/1
X-Liriou-Event: order.paid
X-Liriou-Delivery: 1f7cc5f4-2afb-4c58-b372-f43297a184a4
X-Liriou-Timestamp: 1767061891
X-Liriou-Signature: sha256=5d3f…e9a1

{"id":"1f7cc5f4-2afb-4c58-b372-f43297a184a4","event":"order.paid","createdAt":"2026-12-30T02:31:02.004Z","data":{ … }}
```

- `X-Liriou-Delivery` é igual ao `id` do corpo e **não muda entre tentativas**. Use-o para descartar repetidos.
- `X-Liriou-Timestamp` é o horário do envio desta tentativa, em segundos desde 1970 (Unix).
- O corpo é montado na primeira tentativa e reenviado idêntico. `data` reflete o estado daquele momento: se precisar do estado atual, consulte `GET /orders/:id` ou `GET /products/:sku`.
- Os avisos podem chegar fora de ordem. Compare o `updatedAt` de `data` com o que você já tem.

### Entrega e novas tentativas

- Conta como entregue **apenas uma resposta 2xx** em até **10 s**. Redirecionamentos (3xx) contam como falha.
- Se falhar, a Líriou tenta de novo depois de **1 min, 5 min, 30 min, 2 h, 6 h e 24 h** (7 tentativas no total).
- Depois disso, o aviso fica como "falhou" e a loja pode reenviá-lo pelo painel, com o mesmo id e o mesmo corpo.
- Responda rápido (ex.: `202`) e processe depois.

### Como verificar a assinatura

`X-Liriou-Signature` = `sha256=` + HMAC-SHA256 em hexadecimal, com o seu `secret`, calculado sobre:

```
<X-Liriou-Timestamp>.<corpo bruto, exatamente como recebido>
```

Para verificar:
1. Use o **corpo bruto**. Não faça o parse do JSON para depois serializar de novo.
2. Compare em tempo constante.
3. Recuse timestamps com mais de 5 minutos de diferença, para evitar o reaproveitamento de uma requisição antiga.

**Node.js (Express)**

```js
const crypto = require('node:crypto')
const express = require('express')

const SECRET = process.env.LIRIOU_WEBHOOK_SECRET

function isValid(rawBody, timestamp, signature) {
  if (!timestamp || !signature?.startsWith('sha256=')) return false
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const expected = crypto.createHmac('sha256', SECRET).update(`${timestamp}.${rawBody}`).digest('hex')
  const received = signature.slice('sha256='.length)
  return received.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'))
}

const app = express()
app.post('/webhooks/liriou', express.raw({ type: 'application/json' }), (req, res) => {
  const raw = req.body.toString('utf8')
  if (!isValid(raw, req.get('X-Liriou-Timestamp'), req.get('X-Liriou-Signature'))) return res.sendStatus(401)
  const event = JSON.parse(raw)
  // descarte repetidos por event.id (= X-Liriou-Delivery) e enfileire o processamento
  res.sendStatus(202)
})
```

**Python**

```python
import hmac, hashlib, time

def is_valid(raw_body: bytes, timestamp: str, signature: str, secret: str) -> bool:
    if not timestamp or not signature.startswith("sha256="):
        return False
    if abs(time.time() - int(timestamp)) > 300:
        return False
    expected = hmac.new(secret.encode(), timestamp.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(signature[len("sha256="):], expected)
```

---

## 8. Configurações

### `PUT /settings`

```json
{ "stockManagedExternally": true }
```

A resposta repete o valor gravado. Com `true`:
- o painel da Líriou mostra "Estoque gerenciado pelo Synk";
- o painel deixa de aceitar entradas e saídas manuais e o estoque inicial no cadastro;
- o estoque passa a mudar só por `PUT /stock` e pelas vendas da loja (reserva e baixa).

A loja pode desligar isso no painel se a integração for desfeita.

---

## 9. Primeira sincronização (sugestão)

1. `GET /store` para conferir a chave.
2. `PUT /webhook` e depois `POST /webhook/test`.
3. `GET /products?limit=200` (todas as páginas) para casar os produtos por SKU. Não envie saldo para os SKUs com `isKit: true`.
4. `PUT /stock` com o saldo de todos os SKUs (em lotes de até 500).
5. `PUT /settings` com `{ "stockManagedExternally": true }`.
6. A partir daí:
   - use os webhooks para pedidos e mudanças da loja;
   - rode uma conferência periódica com `updatedSince`, como rede de segurança;
   - use `PUT /stock` a cada mudança de saldo no ERP.

## 10. Diferenças em relação ao rascunho do contrato

- `payment.fee` vem sempre `null`: o Mercado Pago ainda não informa a taxa por aqui.
- Campos acrescentados:
  - `order.cancellation`;
  - `items[].kitComponents`;
  - as peças com escolha de cor nos kits (`sku: null` + `group` + `options`);
  - `fields` nos erros de validação.
- `PUT /stock` exige `Idempotency-Key`.
- Kits não recebem saldo (`is_kit`). O estoque deles vem das peças.
