/**
 * Dinheiro trafega em centavos (inteiro) dentro do domínio para evitar erro de ponto flutuante.
 * Na borda HTTP convertemos para reais (number com 2 casas).
 */
export type Cents = number

export const toCents = (reais: number): Cents => Math.round(reais * 100)

export const toReais = (cents: Cents): number => Math.round(cents) / 100

/** Percentual aplicado em centavos, sempre arredondando para o centavo mais próximo. */
export const percentOf = (cents: Cents, rate: number): Cents => Math.round(cents * rate)

/** Centavos → "129.90" (texto com 2 casas, sem passar por ponto flutuante). Formato da API de integração. */
export const centsToDecimal = (cents: Cents): string => {
  const abs = Math.abs(Math.round(cents))
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** "129.90" / "129.9" / "129" → centavos. null se não for um valor em reais válido (até 2 casas, não negativo). */
export const decimalToCents = (value: string): Cents | null => {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}
