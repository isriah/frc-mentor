import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import type { Plan } from '../src/plans'
import { checkClientToolInput, planToolCalls, runServerTool, toolsFor } from '../src/tools'

type Block = Anthropic.Beta.Messages.BetaContentBlock

function toolUse(id: string, name: string, input: Record<string, unknown>): Block {
  return { type: 'tool_use', id, name, input } as Block
}

describe('tool list', () => {
  const typeOf = (model: string, name: string) => toolsFor(model).find(tool => 'name' in tool && tool.name === name)?.type

  it('has unique names', () => {
    const names = toolsFor('claude-opus-5-5').map(tool => ('name' in tool ? tool.name : ''))
    expect(new Set(names).size).toBe(names.length)
  })

  it('gives Haiku the basic web tools and other models the filtering ones', () => {
    expect(typeOf('claude-haiku-5-5', 'web_search')).toBe('web_search_20250305')
    expect(typeOf('claude-haiku-5-5', 'web_fetch')).toBe('web_fetch_20250910')
    expect(typeOf('claude-opus-5-5', 'web_search')).toBe('web_search_20260209')
    expect(typeOf('claude-sonnet-5-5', 'web_fetch')).toBe('web_fetch_20260209')
  })
})

describe('planToolCalls', () => {
  it('splits server tools from extension tools and rejects bad input', () => {
    const plan = planToolCalls([
      { type: 'text', text: 'Let me look.', citations: null } as Block,
      toolUse('a', 'read_file', { path: 'src/Robot.java' }),
      toolUse('b', 'load_skill', { name: 'ref-season' }),
      toolUse('c', 'write_sandbox_file', { file_name: '../Robot.java', content: 'x' }),
      toolUse('d', 'run_shell', { command: 'rm -rf /' }),
    ])
    expect(plan.clientCalls.map(call => call.id)).toEqual(['a'])
    expect(plan.serverCalls.map(call => call.id)).toEqual(['b'])
    expect(plan.rejected.map(result => result.tool_use_id)).toEqual(['c', 'd'])
    expect(plan.rejected.every(result => result.is_error)).toBe(true)
  })
})

describe('checkClientToolInput', () => {
  it('allows only plain teaching file names in the sandbox', () => {
    expect(checkClientToolInput('write_sandbox_file', { file_name: 'pid-demo.html', content: '<p>hi</p>' })).toBeUndefined()
    expect(checkClientToolInput('write_sandbox_file', { file_name: 'Elevator.java', content: '' })).toBeDefined()
    expect(checkClientToolInput('write_sandbox_file', { file_name: 'sub/demo.html', content: '' })).toBeDefined()
    expect(checkClientToolInput('write_sandbox_file', { file_name: '.gitignore', content: '*' })).toBeDefined()
  })

  it('checks regular expressions before the extension runs them', () => {
    expect(checkClientToolInput('search_code', { pattern: 'set\\(' })).toBeUndefined()
    expect(checkClientToolInput('search_code', { pattern: '(' })).toContain("isn't a valid regular expression")
  })
})

describe('runServerTool', () => {
  const plan: Plan = {
    id: 3, title: 'Elevator tasks', workspace: 'robot', content: '### H1. Hold position', active: 1, created_at: '2026-12-22 10:00:00', updated_at: '2026-12-22 10:00:00',
  }
  const deps = { saveNotes: vi.fn(async () => {}), fileFeedback: vi.fn(async () => 42), activePlans: vi.fn(async () => [plan]) }

  it('loads a plan by number, and names the active ones when the number is wrong', async () => {
    const load = (id: unknown) => runServerTool(toolUse('p', 'load_plan', { id }) as Anthropic.Beta.Messages.BetaToolUseBlock, deps)
    const found = await load(3)
    expect(found.is_error).toBeFalsy()
    expect(String(found.content)).toContain('### H1. Hold position')
    const missing = await load(9)
    expect(missing.is_error).toBe(true)
    expect(String(missing.content)).toContain('3 (Elevator tasks)')
    deps.activePlans.mockResolvedValueOnce([])
    expect(String((await load(3)).content)).toContain('no active plans')
  })

  it('loads a skill', async () => {
    const result = await runServerTool(toolUse('x', 'load_skill', { name: 'ref-style-guide' }) as Anthropic.Beta.Messages.BetaToolUseBlock, deps)
    expect(result.is_error).toBeFalsy()
    expect(String(result.content)).toContain('style')
  })

  it('saves notes and refuses notes that are too long', async () => {
    await runServerTool(toolUse('x', 'update_notes', { notes: '- learned commands' }) as Anthropic.Beta.Messages.BetaToolUseBlock, deps)
    expect(deps.saveNotes).toHaveBeenCalledWith('- learned commands')
    const long = await runServerTool(toolUse('y', 'update_notes', { notes: 'x'.repeat(7000) }) as Anthropic.Beta.Messages.BetaToolUseBlock, deps)
    expect(long.is_error).toBe(true)
  })

  it('files feedback to the review queue', async () => {
    const result = await runServerTool(
      toolUse('z', 'file_feedback', { title: 'Bad link', body: 'The link 404s.' }) as Anthropic.Beta.Messages.BetaToolUseBlock,
      deps,
    )
    expect(deps.fileFeedback).toHaveBeenCalledWith('Bad link', 'The link 404s.')
    expect(String(result.content)).toContain('report #42')
  })
})
