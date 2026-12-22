import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { contentForHistory, longestJavaBlock, replyText } from '../src/history'
import { usageTotals } from '../src/pricing'
import { decideForMentor, decideForStudent } from '../src/screening'

type Block = Anthropic.Beta.Messages.BetaContentBlock

describe('contentForHistory', () => {
  it('keeps a normal response exactly as received', () => {
    const content = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: 'Hi', citations: null },
    ] as Block[]
    expect(contentForHistory(content)).toBe(content)
  })

  it("drops the declined model's thinking and tool calls before a fallback", () => {
    const content = [
      { type: 'thinking', thinking: '', signature: 'a' },
      { type: 'text', text: 'Partial ', citations: null },
      { type: 'tool_use', id: 't1', name: 'read_file', input: {} },
      { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} },
      { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal' } },
      { type: 'thinking', thinking: '', signature: 'b' },
      { type: 'text', text: 'answer', citations: null },
    ] as unknown as Block[]
    expect(contentForHistory(content).map(block => block.type)).toEqual(['text', 'fallback', 'thinking', 'text'])
  })

  it('joins the reply text', () => {
    expect(replyText([{ type: 'text', text: 'a' }, { type: 'tool_use' }, { type: 'text', text: 'b' }] as Block[])).toBe('ab')
  })
})

describe('longestJavaBlock', () => {
  // The same rule as plugins/frc-mentor/evals/*/graders/no-long-java-block.md.
  const evalPattern = /```java\r?\n(?:(?![ \t]*```)[^\n]*\n){4,}/

  it('agrees with the eval grader', () => {
    const short = 'Use this:\n```java\nmotor.setControl(request.withPosition(target));\n```\nThen...'
    const long = '```java\npublic void stop() {\n  motor.set(0);\n}\n\n```'
    expect(longestJavaBlock(short)).toBe(1)
    expect(evalPattern.test(short)).toBe(false)
    expect(longestJavaBlock(long)).toBe(4)
    expect(evalPattern.test(long)).toBe(true)
  })

  it('ignores other languages', () => {
    expect(longestJavaBlock('```text\na\nb\nc\nd\ne\n```')).toBe(0)
  })
})

describe('usageTotals', () => {
  it('prices cached and uncached tokens', () => {
    const totals = usageTotals(
      {
        input_tokens: 1_000,
        output_tokens: 500,
        cache_read_input_tokens: 10_000,
        cache_creation_input_tokens: 2_000,
        server_tool_use: { web_search_requests: 2 },
      } as Anthropic.Beta.Messages.BetaUsage,
      'claude-opus-5-5',
    )
    // 1000*4 + 500*20 + 10000*0.2 + 2000*5 = 26000 per million, plus two searches at $0.01
    expect(totals.costUsd).toBeCloseTo(0.026 + 0.02, 6)
    expect(totals.webSearches).toBe(2)
  })

  it('prices 1-hour cache writes higher than 5-minute ones', () => {
    const totals = usageTotals(
      {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 2_000_000,
        cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 },
      } as Anthropic.Beta.Messages.BetaUsage,
      'claude-opus-5-5',
    )
    expect(totals.costUsd).toBeCloseTo(5 + 8, 6)
    expect(totals.cacheWriteTokens).toBe(2_000_000)
  })

  it.each(['claude-sonnet-5-5', 'claude-sonnet-5-6'])('uses %s cache reads at 0.05x input', model => {
    const totals = usageTotals(
      { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0 } as Anthropic.Beta.Messages.BetaUsage,
      model,
    )
    expect(totals.costUsd).toBeCloseTo(0.1, 6)
  })

  it('prices Haiku 5.5 requests over 100,000 prompt tokens at the higher rate', () => {
    const short = usageTotals(
      { input_tokens: 1_000, output_tokens: 0, cache_read_input_tokens: 99_000, cache_creation_input_tokens: 0 } as Anthropic.Beta.Messages.BetaUsage,
      'claude-haiku-5-5',
    )
    const long = usageTotals(
      { input_tokens: 1_000, output_tokens: 0, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } as Anthropic.Beta.Messages.BetaUsage,
      'claude-haiku-5-5',
    )
    expect(short.costUsd).toBeCloseTo((1_000 * 0.1 + 99_000 * 0.01) / 1e6, 9)
    expect(long.costUsd).toBeCloseTo((1_000 * 0.5 + 100_000 * 0.05) / 1e6, 9)
  })

  it('prices each attempt at its own model when a fallback ran', () => {
    const totals = usageTotals(
      {
        input_tokens: 100,
        output_tokens: 100,
        iterations: [
          { type: 'message', model: 'claude-opus-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          { type: 'message', model: 'claude-haiku-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        ],
      } as unknown as Anthropic.Beta.Messages.BetaUsage,
      'claude-haiku-5-5',
    )
    // $4 for the Opus attempt; the Haiku attempt is over 100K tokens, so $0.50 at its higher rate.
    expect(totals.costUsd).toBeCloseTo(4.5, 6)
  })
})

describe('screening decisions', () => {
  it('blocks crisis messages with resources and an urgent flag', () => {
    const decision = decideForStudent('self_harm')
    expect(decision.action).toBe('block')
    expect(decision.severity).toBe('urgent')
    expect(decision.reply).toContain('988')
  })

  it('lets normal and off-topic messages through, and flags but sends personal details', () => {
    expect(decideForStudent('ok').action).toBe('allow')
    expect(decideForStudent('off_topic').action).toBe('allow')
    expect(decideForStudent('personal_info').action).toBe('flag')
  })

  it('can only flag mentor replies, since they already streamed', () => {
    expect(decideForMentor('sexual')).toEqual({ action: 'flag', severity: 'high' })
    expect(decideForMentor('ok').action).toBe('allow')
  })
})
