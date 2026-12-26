import { describe, expect, it } from 'vitest'
import { formatPlanList, MAX_PLAN_CHARS, parsePlanFields, planHeadings, type Plan } from '../src/plans'
import { studentMessageText } from '../src/prompt'

function plan(fields: Partial<Plan>): Plan {
  return {
    id: 1, title: 'Tasks', workspace: null, content: '## One\n\n### S1. Start', active: 1,
    created_at: '2026-12-22 10:00:00', updated_at: '2026-12-22 10:00:00', ...fields,
  }
}

describe('planHeadings', () => {
  it('finds sections and tasks, but not other levels or code', () => {
    const text = '# Title\r\n## Part one\r\n### S1. Start ##\r\n#### Detail\r\n```\r\n## not a heading\r\n```\r\n### S2. Drive'
    expect(planHeadings(text)).toEqual([
      { level: 2, text: 'Part one' },
      { level: 3, text: 'S1. Start' },
      { level: 3, text: 'S2. Drive' },
    ])
  })

  it('keeps a code block open until its own fence closes it', () => {
    expect(planHeadings('````\n```\n## inside\n````\n## outside')).toEqual([{ level: 2, text: 'outside' }])
    expect(planHeadings('```java\n~~~\n## inside\n```\n## outside')).toEqual([{ level: 2, text: 'outside' }])
  })
})

describe('formatPlanList', () => {
  it('is left out when there are no active plans', () => {
    expect(formatPlanList([], 'robot')).toBeUndefined()
  })

  it('shows tasks for the open project and for general plans, and one line for other projects', () => {
    const list = formatPlanList(
      [plan({ id: 1, workspace: 'Robot-A', content: '### A1. Mine' }), plan({ id: 2, content: '### G1. General' }), plan({ id: 3, title: 'Other bot', workspace: 'robot-b', content: '### B1. Theirs' })],
      'robot-a',
    )!
    expect(list).toContain('A1. Mine')
    expect(list).toContain('G1. General')
    expect(list).toContain('Plan 3: Other bot (for the project `robot-b`)')
    expect(list).not.toContain('B1. Theirs')
  })

  it('cuts very long task lists', () => {
    const content = Array.from({ length: 75 }, (_, i) => `### T${i}. Task`).join('\n')
    const list = formatPlanList([plan({ content })], 'robot')!
    expect(list).toContain('T59. Task')
    expect(list).not.toContain('T60. Task')
    expect(list).toContain('15 more')
  })

  it('goes with the first message only', () => {
    const plans = formatPlanList([plan({})], 'robot')
    expect(studentMessageText({ message: 'hi', plans, isFirstMessage: true }).text).toContain('<project_plans>')
    expect(studentMessageText({ message: 'hi', plans, isFirstMessage: false }).text).toBe('hi')
  })
})

describe('parsePlanFields', () => {
  it('tidies what a mentor typed and leaves out what was not sent', () => {
    expect(parsePlanFields({ title: '  Elevator \n tasks ', workspace: '  ' })).toEqual({ title: 'Elevator tasks', workspace: null })
    expect(parsePlanFields({ active: false })).toEqual({ active: false })
  })

  it('refuses empty or oversized plans, paths, and wrong types', () => {
    expect(() => parsePlanFields({ title: ' ' })).toThrow(/title/)
    expect(() => parsePlanFields({ content: '' })).toThrow(/empty/)
    expect(() => parsePlanFields({ content: 'x'.repeat(MAX_PLAN_CHARS + 1) })).toThrow(/40,001 characters/)
    expect(() => parsePlanFields({ workspace: 'C:\\robots\\321' })).toThrow(/folder/)
    expect(() => parsePlanFields({ active: 1 })).toThrow(/true or false/)
    expect(() => parsePlanFields({ title: 7 })).toThrow(/text/)
  })
})
