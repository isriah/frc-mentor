import type Anthropic from '@anthropic-ai/sdk'

// US dollars per million tokens, from Anthropic's published API prices (October 2026).
// Costs in reports are estimates from token counts; the Claude Console has the real bill.
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number }

const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
}

// Unknown models are priced like the most expensive one here, so limits err on the safe side.
const FALLBACK_PRICE: Price = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }

const WEB_SEARCH_USD = 0.01

export interface UsageTotals {
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  webSearches: number
  costUsd: number
}

type TokenCounts = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  model?: string | null
}

function priceFor(model: string): Price {
  return PRICES[model] ?? FALLBACK_PRICE
}

function costOf(counts: TokenCounts, model: string): number {
  const price = priceFor(model)
  return (
    ((counts.input_tokens ?? 0) * price.input +
      (counts.output_tokens ?? 0) * price.output +
      (counts.cache_read_input_tokens ?? 0) * price.cacheRead +
      (counts.cache_creation_input_tokens ?? 0) * price.cacheWrite) /
    1_000_000
  )
}

/**
 * Totals one response's usage. When the response lists per-attempt iterations (server tool
 * loops, or a refusal that fell back to another model), each attempt is priced at its own
 * model's rates.
 */
export function usageTotals(usage: Anthropic.Beta.Messages.BetaUsage, model: string): UsageTotals {
  const iterations = (usage.iterations ?? []) as TokenCounts[]
  const attempts: TokenCounts[] = iterations.filter(entry => typeof entry.input_tokens === 'number')
  const counted: TokenCounts[] = attempts.length > 0 ? attempts : [usage]
  const webSearches = usage.server_tool_use?.web_search_requests ?? 0

  const totals: UsageTotals = {
    model,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches,
    costUsd: webSearches * WEB_SEARCH_USD,
  }
  for (const attempt of counted) {
    totals.inputTokens += attempt.input_tokens ?? 0
    totals.outputTokens += attempt.output_tokens ?? 0
    totals.cacheReadTokens += attempt.cache_read_input_tokens ?? 0
    totals.cacheWriteTokens += attempt.cache_creation_input_tokens ?? 0
    totals.costUsd += costOf(attempt, attempt.model ?? model)
  }
  return totals
}

/** The context size of the last model call: what the next call will at least have to read. */
export function contextTokens(usage: Anthropic.Beta.Messages.BetaUsage): number {
  return (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
}
