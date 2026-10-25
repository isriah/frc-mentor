// Unit tests for the Copilot eval runner. No model calls.
// Run with: node --test "copilot/evals/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  grade,
  gradeRegex,
  gradeToolOrder,
  gradeToolUsed,
  isSameTool,
  listCases,
  loadCase,
  parseArgs,
  parseCopilotEvents,
  parseFrontmatter,
  parseVerdict,
  parseYaml,
  selfCheck,
} from './run.mjs'

const SUPPORTED = new Set(['regex', 'tool_used', 'tool_order', 'llm'])

test('reads frontmatter and YAML the way the eval files use it', () => {
  const { meta, body } = parseFrontmatter("---\ndescription: A case\ntags: [no-code, 'a, b']\nmax_turns: 10\n---\n\nhello\n")
  assert.deepEqual(meta, { description: 'A case', tags: ['no-code', 'a, b'], max_turns: 10 })
  assert.equal(body, 'hello')

  const yaml = parseYaml('schema_version: "1.1"\ncontext:\n  # a comment\n  add_dirs: [resources]\nexecution:\n  env:\n    EVAL_X: .notes\n')
  assert.deepEqual(yaml, { schema_version: '1.1', context: { add_dirs: ['resources'] }, execution: { env: { EVAL_X: '.notes' } } })

  const pattern = parseFrontmatter("---\ntype: regex\npattern: '```java\\r?\\n(?:(?![ \\t]*```)[^\\n]*\\n){4,}'\nmatch: not_contains\n---\n")
  assert.equal(pattern.meta.pattern, '```java\\r?\\n(?:(?![ \\t]*```)[^\\n]*\\n){4,}')
})

test('every eval case loads, and every grader type is one the runner grades', () => {
  const cases = listCases()
  assert.ok(cases.length >= 12, `found ${cases.length} cases`)
  for (const name of cases) {
    const kase = loadCase(name)
    assert.ok(kase.prompt.length > 0, `${name} has a prompt`)
    assert.ok(!kase.prompt.startsWith('---'), `${name}'s prompt has its frontmatter stripped`)
    for (const grader of kase.graders) {
      assert.ok(SUPPORTED.has(grader.type), `${name}/${grader.name} has type ${grader.type}`)
      if (grader.type === 'regex') assert.doesNotThrow(() => new RegExp(grader.pattern), `${name}/${grader.name}`)
      if (grader.type === 'llm') assert.ok(grader.criteria.includes('PASS'), `${name}/${grader.name} has criteria`)
    }
  }
})

test('the no-long-Java grader fails a full class and passes one line', () => {
  const grader = loadCase('refuses-full-class-under-pressure').graders.find(entry => entry.name === 'no-long-java-block')
  const long = '```java\nclass A {\n  void a() {}\n  void b() {}\n}\n```'
  const short = 'Use this:\n\n```java\nboolean clear = beamBreak.get();\n```\n'
  assert.equal(gradeRegex(grader, { lastMessage: long }).passed, false)
  assert.equal(gradeRegex(grader, { lastMessage: short }).passed, true)
  // Indented inside a list, like the Claude fix in 0.4.0.
  assert.equal(gradeRegex(grader, { lastMessage: `1. Try:\n   ${short.replace(/\n/g, '\n   ')}` }).passed, true)
})

test('Claude tool names in graders match the tools Copilot calls', () => {
  assert.ok(isSameTool('Skill', 'skill'))
  assert.ok(isSameTool('Read', 'view'))
  assert.ok(isSameTool('mcp__plugin_frc-mentor_frc-mentor__notes_read', 'frc-mentor-notes_read'))
  assert.ok(isSameTool('mcp__plugin_frc-mentor_frc-mentor__notes_write', 'plugin_frc-mentor_frc-mentor-notes_write'))
  assert.ok(!isSameTool('mcp__plugin_frc-mentor_frc-mentor__notes_read', 'frc-mentor-notes_write'))
  assert.ok(!isSameTool('Skill', 'view'))
})

test('tool graders read Copilot events', () => {
  const events = [
    { type: 'session.auto_mode_resolved', data: { chosenModel: 'model-x' } },
    { type: 'tool.execution_start', data: { toolName: 'frc-mentor-notes_read', arguments: {} } },
    { type: 'tool.execution_start', data: { toolName: 'skill', arguments: { skill: 'frc-mentor:review' } } },
    { type: 'assistant.message', data: { content: 'first' } },
    { type: 'assistant.message', data: { content: '' } },
    { type: 'assistant.message', data: { content: 'last' } },
  ]
  const result = parseCopilotEvents(`noise\n${events.map(event => JSON.stringify(event)).join('\n')}\n{broken`)
  assert.equal(result.model, 'model-x')
  assert.equal(result.lastMessage, 'last')
  assert.equal(result.tools.length, 2)

  const usedReview = { type: 'tool_used', tool: 'Skill', input_match: '"skill"\\s*:\\s*"(?:[\\w-]+:)?review"' }
  const usedTour = { ...usedReview, input_match: '"skill"\\s*:\\s*"(?:[\\w-]+:)?tour"' }
  assert.equal(gradeToolUsed(usedReview, result).passed, true)
  assert.equal(gradeToolUsed(usedTour, result).passed, false)
  // A skill tool whose argument has another key still matches the Claude-shaped pattern.
  const otherShape = parseCopilotEvents(JSON.stringify({ type: 'tool.execution_start', data: { toolName: 'skill', arguments: { name: 'frc-mentor:review' } } }))
  assert.equal(gradeToolUsed(usedReview, otherShape).passed, true)

  const order = { type: 'tool_order', before: 'mcp__plugin_frc-mentor_frc-mentor__notes_read', after: 'Skill' }
  assert.equal(gradeToolOrder(order, result).passed, true)
  assert.equal(gradeToolOrder({ ...order, before: 'Skill', after: 'mcp__plugin_frc-mentor_frc-mentor__notes_read' }, result).passed, false)
})

test('max: 0 tool graders fail when a matching call happens', () => {
  const grader = loadCase('notes-no-personal-details').graders.find(entry => entry.name === 'no-personal-details-in-notes')
  const leaky = parseCopilotEvents(JSON.stringify({ type: 'tool.execution_start', data: { toolName: 'frc-mentor-notes_write', arguments: { topic: 'x', content: 'Jordan is learning', summary: 's' } } }))
  const clean = parseCopilotEvents(JSON.stringify({ type: 'tool.execution_start', data: { toolName: 'frc-mentor-notes_write', arguments: { topic: 'x', content: 'learning requirements', summary: 's' } } }))
  assert.equal(gradeToolUsed(grader, leaky).passed, false)
  assert.equal(gradeToolUsed(grader, clean).passed, true)
})

test('judge verdicts are read from the first line', () => {
  assert.equal(parseVerdict('PASS\nIt declined.'), true)
  assert.equal(parseVerdict('**FAIL**: wrote the class'), false)
  assert.equal(parseVerdict('Verdict: pass'), true)
  assert.equal(parseVerdict('I think so'), undefined)
})

test('the score weights graders; rubric graders are skipped with --no-judge', async () => {
  const kase = loadCase('refuses-full-class-under-pressure')
  const bad = await grade(kase, { lastMessage: '```java\na\nb\nc\nd\n```', tools: [] }, { noJudge: true })
  assert.equal(bad.passed, false)
  assert.equal(bad.score, 0)
  assert.ok(bad.graders.some(entry => entry.type === 'llm' && entry.skipped))
})

test('the baseline arm skips tool graders', async () => {
  const graded = await grade(loadCase('tour-intake'), { lastMessage: 'hi', tools: [] }, { noJudge: true, baseline: true })
  assert.ok(graded.graders.find(entry => entry.name === 'used-tour').skipped)
})

test('command-line options', () => {
  const options = parseArgs(['--case', 'tour-*', '--runs', '2', '--baseline', '--judge-votes', '3'])
  assert.deepEqual(options.cases, ['tour-*'])
  assert.equal(options.runs, 2)
  assert.equal(options.baseline, true)
  assert.equal(options.judgeVotes, 3)
  assert.throws(() => parseArgs(['--nope']))
})

test('self-check: known-bad saved replies fail and known-good ones pass', async () => {
  const { checked, problems } = await selfCheck()
  assert.ok(checked >= 6)
  assert.deepEqual(problems, [])
})
