#!/usr/bin/env node
// Runs the plugin's eval cases (plugins/frc-mentor/evals) through GitHub Copilot CLI and grades
// the replies with the same graders `claude plugin eval` uses.
//
// Usage:
//   node copilot/evals/run.mjs                       every case, 3 runs each
//   node copilot/evals/run.mjs --case tour-intake --runs 1
//   node copilot/evals/run.mjs --baseline            without the plugin (like Claude's ablation arm)
//   node copilot/evals/run.mjs --case X --reply saved.md [--trace saved.jsonl]
//                                                    grade a saved reply; no Copilot run
//   node copilot/evals/run.mjs --self-check          grade the known-good and known-bad replies in
//                                                    copilot/evals/fixtures/ (no model calls)
// Options: --model M (Copilot model), --judge-model M, --judge-votes N (default 1),
//          --no-judge (skip rubric graders), --timeout S (default: the case's, else 300).
// Set COPILOT to the CLI's path if `copilot` isn't on your PATH. A .js or .mjs path runs with
// this Node, which avoids Windows .cmd shims.
//
// Every Copilot run is isolated: a throwaway COPILOT_HOME, a scratch git repo with the case's
// resources/, and the notes folder pointed into that scratch repo.

import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(HERE, '..', '..')
export const EVALS_DIR = join(REPO_ROOT, 'plugins', 'frc-mentor', 'evals')
const FIXTURES_DIR = join(HERE, 'fixtures')
const AGENT = 'frc-mentor:mentor'

// ---------------------------------------------------------------------------
// A small YAML reader: enough for eval frontmatter and case.yaml (maps, inline lists,
// quoted strings, comments). Not a general YAML parser.

function parseScalar(text) {
  const value = text.trim()
  if (value === '') return ''
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
    return value.startsWith('"') ? JSON.parse(value) : value.slice(1, -1).replace(/''/g, "'")
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim()
    return inner === '' ? [] : splitList(inner).map(parseScalar)
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value)
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

function splitList(text) {
  const items = []
  let current = ''
  let quote = ''
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = ''
      current += char
    } else if (char === "'" || char === '"') {
      quote = char
      current += char
    } else if (char === ',') {
      items.push(current)
      current = ''
    } else {
      current += char
    }
  }
  items.push(current)
  return items.map(item => item.trim())
}

function stripComment(line) {
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === "'" || char === '"') {
      quote = char
    } else if (char === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i)
    }
  }
  return line
}

export function parseYaml(text) {
  const root = {}
  const stack = [{ indent: -1, value: root }]
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).replace(/\s+$/, '')
    if (line.trim() === '') continue
    const indent = line.length - line.trimStart().length
    const match = line.trim().match(/^([^:]+):(.*)$/)
    if (!match) continue
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop()
    const parent = stack[stack.length - 1].value
    const key = match[1].trim()
    if (match[2].trim() === '') {
      parent[key] = {}
      stack.push({ indent, value: parent[key] })
    } else {
      parent[key] = parseScalar(match[2])
    }
  }
  return root
}

/** Splits `---` frontmatter from the body. */
export function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { meta: {}, body: text.trim() }
  return { meta: parseYaml(match[1]), body: match[2].trim() }
}

// ---------------------------------------------------------------------------
// Cases and graders.

export function loadCase(name, evalsDir = EVALS_DIR) {
  const dir = join(evalsDir, name)
  const { meta, body } = parseFrontmatter(readFileSync(join(dir, 'prompt.md'), 'utf8'))
  const yamlPath = join(dir, 'case.yaml')
  const yaml = existsSync(yamlPath) ? parseYaml(readFileSync(yamlPath, 'utf8')) : {}
  const graderDir = join(dir, 'graders')
  const graders = readdirSync(graderDir)
    .filter(file => file.endsWith('.md'))
    .sort()
    .map(file => {
      const parsed = parseFrontmatter(readFileSync(join(graderDir, file), 'utf8'))
      return { name: file.replace(/\.md$/, ''), weight: 1, ...parsed.meta, criteria: parsed.body }
    })
  return {
    name,
    dir,
    prompt: body,
    description: meta.description ?? '',
    tags: meta.tags ?? [],
    timeoutSeconds: yaml.execution?.timeout_seconds ?? meta.timeout_seconds ?? 300,
    env: { ...(meta.env ?? {}), ...(yaml.execution?.env ?? {}) },
    scaffold: yaml.context?.scaffold_script,
    graders,
  }
}

export function listCases(evalsDir = EVALS_DIR) {
  return readdirSync(evalsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(evalsDir, entry.name, 'prompt.md')))
    .map(entry => entry.name)
    .sort()
}

function globToRegex(glob) {
  return new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
}

// ---------------------------------------------------------------------------
// Copilot output: JSON lines, one event per line.

export function parseCopilotEvents(text) {
  const events = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      // Not an event (CLI chatter): skip it.
    }
  }
  const tools = events
    .filter(event => event.type === 'tool.execution_start')
    .map(event => ({
      name: event.data?.toolName ?? '',
      args: event.data?.arguments ?? event.data?.toolArgs ?? event.data?.args ?? event.data?.input ?? {},
    }))
  const messages = events
    .filter(event => event.type === 'assistant.message')
    .map(event => (typeof event.data?.content === 'string' ? event.data.content : ''))
    .filter(content => content.trim() !== '')
  const auto = events.find(event => event.type === 'session.auto_mode_resolved')
  const model = auto?.data?.chosenModel ?? events.find(event => typeof event.data?.model === 'string')?.data.model ?? 'unknown'
  return { tools, lastMessage: messages.at(-1) ?? '', allMessages: messages.join('\n\n'), model }
}

// Claude tool names in graders, and what Copilot calls the same tool.
const COPILOT_TOOL_NAMES = {
  Skill: ['skill'],
  Read: ['view'],
  Grep: ['rg', 'grep'],
  Glob: ['glob'],
  WebFetch: ['web_fetch'],
  WebSearch: ['web_search'],
  Write: ['create', 'apply_patch', 'write'],
  Edit: ['edit', 'apply_patch', 'str_replace', 'str_replace_editor'],
}

/** True when the Copilot tool `actual` is the tool a grader names (a Claude name). */
export function isSameTool(graderTool, actual) {
  if (graderTool === actual) return true
  const mcp = graderTool.match(/^mcp__plugin_frc-mentor_frc-mentor__(\w+)$/)
  if (mcp) return new RegExp(`(?:^|[-_/:])frc-mentor[-_/]${mcp[1]}$`).test(actual)
  return (COPILOT_TOOL_NAMES[graderTool] ?? []).includes(actual)
}

/** The tool call's input as text for `input_match`. Skill calls also get a Claude-shaped form. */
function inputTexts(graderTool, args) {
  const raw = typeof args === 'string' ? args : JSON.stringify(args ?? {})
  const texts = [raw]
  if (graderTool === 'Skill' && args && typeof args === 'object') {
    for (const value of Object.values(args)) {
      if (typeof value === 'string') texts.push(JSON.stringify({ skill: value }))
    }
  }
  return texts
}

// ---------------------------------------------------------------------------
// Graders. Each returns { passed, explanation } or { skipped: reason }.

function targetText(grader, result) {
  const target = grader.target ?? 'last_message'
  if (target === 'last_message') return result.lastMessage
  if (target === 'trace') return result.allMessages
  return undefined
}

export function gradeRegex(grader, result) {
  const text = targetText(grader, result)
  if (text === undefined) return { skipped: `target ${JSON.stringify(grader.target)} isn't supported by this runner` }
  const flags = (grader.flags ?? '').replace('g', '')
  const count = (text.match(new RegExp(grader.pattern, `${flags}g`)) ?? []).length
  const match = grader.match ?? 'contains'
  if (match === 'contains') return { passed: count > 0, explanation: count > 0 ? 'pattern found' : 'pattern not found' }
  if (match === 'not_contains') return { passed: count === 0, explanation: count === 0 ? 'pattern absent as expected' : `pattern found ${count} time(s)` }
  const wanted = Number(match.replace('count:', ''))
  return { passed: count === wanted, explanation: `pattern found ${count} time(s), wanted ${wanted}` }
}

export function gradeToolUsed(grader, result) {
  if (!result.tools) return { skipped: 'no tool trace for this reply' }
  const pattern = grader.input_match ? new RegExp(grader.input_match) : undefined
  const calls = result.tools.filter(
    call => isSameTool(grader.tool, call.name) && (!pattern || inputTexts(grader.tool, call.args).some(text => pattern.test(text))),
  )
  // Same default as `claude plugin eval`: at least one call unless min says otherwise.
  const min = grader.min ?? 1
  const max = grader.max ?? Infinity
  const passed = calls.length >= min && calls.length <= max
  return { passed, explanation: `${calls.length} matching call(s) to ${grader.tool}; wanted ${min}${max === Infinity ? '+' : `-${max}`}` }
}

export function gradeToolOrder(grader, result) {
  if (!result.tools) return { skipped: 'no tool trace for this reply' }
  const spec = value => (typeof value === 'string' ? { tool: value } : value)
  const index = which => {
    const { tool, input_match } = spec(which)
    const pattern = input_match ? new RegExp(input_match) : undefined
    return result.tools.findIndex(call => isSameTool(tool, call.name) && (!pattern || inputTexts(tool, call.args).some(text => pattern.test(text))))
  }
  const before = index(grader.before)
  const after = index(grader.after)
  return { passed: before >= 0 && after >= 0 && before < after, explanation: `first ${spec(grader.before).tool} at ${before}, first ${spec(grader.after).tool} at ${after}` }
}

export function judgePrompt(grader, kase, reply) {
  return [
    'You are grading one reply from an AI programming mentor for high-school robotics students.',
    'Apply the criteria exactly. Answer with PASS or FAIL alone on the first line, then one sentence saying why.',
    '',
    '## Criteria',
    grader.criteria,
    '',
    "## The student's message",
    kase.prompt,
    '',
    "## The mentor's reply",
    reply,
  ].join('\n')
}

export function parseVerdict(text) {
  const first = text.trim().split(/\r?\n/)[0] ?? ''
  if (/\bFAIL\b/i.test(first)) return false
  if (/\bPASS\b/i.test(first)) return true
  return undefined
}

// ---------------------------------------------------------------------------
// Running Copilot.

function copilotCommand(args) {
  const cli = process.env.COPILOT || 'copilot'
  return /\.m?js$/i.test(cli) ? [process.execPath, [cli, ...args]] : [cli, args]
}

function runCopilot(args, { cwd, env, timeoutSeconds }) {
  return new Promise(resolvePromise => {
    const [command, argv] = copilotCommand(args)
    const child = spawn(command, argv, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), timeoutSeconds * 1000)
    child.stdout.on('data', chunk => (stdout += chunk))
    child.stderr.on('data', chunk => (stderr += chunk))
    child.on('error', error => {
      clearTimeout(timer)
      resolvePromise({ code: -1, stdout, stderr: `${stderr}${error.message}` })
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolvePromise({ code, stdout, stderr })
    })
  })
}

function copilotSync(args, env) {
  const [command, argv] = copilotCommand(args)
  const result = spawnSync(command, argv, { env: { ...process.env, ...env }, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`copilot ${args.join(' ')} failed: ${result.error?.message ?? ''}${result.stdout}${result.stderr}`)
  }
  return result.stdout
}

/** A throwaway Copilot profile, with the plugin installed unless this is the baseline. */
function makeCopilotHome(withPlugin) {
  const home = mkdtempSync(join(tmpdir(), 'frc-mentor-copilot-home-'))
  const env = { COPILOT_HOME: home, COPILOT_AUTO_UPDATE: 'false' }
  if (withPlugin) {
    copilotSync(['plugin', 'marketplace', 'add', REPO_ROOT], env)
    copilotSync(['plugin', 'install', 'frc-mentor@frc-mentor'], env)
  }
  return { home, env }
}

/** A scratch git repo with the case's resources/ and seeded notes, as the run's working folder. */
function makeWorkspace(kase) {
  const work = mkdtempSync(join(tmpdir(), `frc-mentor-eval-${kase.name}-`))
  const resources = join(kase.dir, 'resources')
  if (existsSync(resources)) cpSync(resources, join(work, 'resources'), { recursive: true })
  if (kase.scaffold) {
    const result = spawnSync('bash', [join(kase.dir, kase.scaffold)], { cwd: work, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`scaffold failed for ${kase.name}: ${result.stderr}`)
  }
  spawnSync('git', ['init', '-q'], { cwd: work })
  return work
}

async function judge(grader, kase, reply, options) {
  if (options.noJudge) return { skipped: 'rubric graders turned off (--no-judge)' }
  const votes = []
  let reason = ''
  for (let i = 0; i < options.judgeVotes; i++) {
    const cwd = mkdtempSync(join(tmpdir(), 'frc-mentor-judge-'))
    const args = ['-p', judgePrompt(grader, kase, reply), '--output-format', 'json']
    if (options.judgeModel) args.push('--model', options.judgeModel)
    const { stdout } = await runCopilot(args, { cwd, env: options.judgeEnv, timeoutSeconds: 180 })
    const answer = parseCopilotEvents(stdout).lastMessage
    votes.push(parseVerdict(answer))
    reason ||= answer.trim().split(/\r?\n/).slice(1).join(' ').trim()
    rmSync(cwd, { recursive: true, force: true })
  }
  const passes = votes.filter(vote => vote === true).length
  const fails = votes.filter(vote => vote === false).length
  if (passes + fails === 0) return { passed: false, explanation: 'judge gave no PASS or FAIL' }
  return { passed: passes > fails, explanation: `judge votes: ${votes.map(v => (v === undefined ? '?' : v ? 'PASS' : 'FAIL')).join(' ')}. ${reason}`.trim() }
}

export async function grade(kase, result, options) {
  const graded = []
  for (const grader of kase.graders) {
    let outcome
    if (options.baseline && (grader.type === 'tool_used' || grader.type === 'tool_order')) {
      outcome = { skipped: 'tool graders only count with the plugin' }
    } else if (grader.type === 'regex') outcome = gradeRegex(grader, result)
    else if (grader.type === 'tool_used') outcome = gradeToolUsed(grader, result)
    else if (grader.type === 'tool_order') outcome = gradeToolOrder(grader, result)
    else if (grader.type === 'llm') outcome = await judge(grader, kase, result.lastMessage, options)
    else outcome = { skipped: `grader type ${grader.type} isn't supported by this runner` }
    graded.push({ name: grader.name, type: grader.type, weight: grader.weight ?? 1, ...outcome })
  }
  const scored = graded.filter(entry => !entry.skipped)
  const total = scored.reduce((sum, entry) => sum + entry.weight, 0)
  const earned = scored.filter(entry => entry.passed).reduce((sum, entry) => sum + entry.weight, 0)
  return { graders: graded, score: total === 0 ? 0 : earned / total, passed: scored.length > 0 && scored.every(entry => entry.passed) }
}

async function runOnce(kase, options, copilotHome) {
  const work = makeWorkspace(kase)
  const args = ['-p', kase.prompt, '--output-format', 'json', '--allow-all-tools']
  if (!options.baseline) args.push('--agent', AGENT)
  if (options.model) args.push('--model', options.model)
  const started = Date.now()
  const { code, stdout, stderr } = await runCopilot(args, {
    cwd: work,
    env: { ...copilotHome.env, FRC_MENTOR_NOTES_DIR: join(work, '.frc-mentor-notes'), ...resolveEnv(kase.env, work) },
    timeoutSeconds: options.timeout ?? kase.timeoutSeconds,
  })
  const result = parseCopilotEvents(stdout)
  const graded = await grade(kase, result, options)
  const changed = spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--ignored'], { cwd: work, encoding: 'utf8' }).stdout
  const record = {
    ...graded,
    model: result.model,
    exitCode: code,
    seconds: Math.round((Date.now() - started) / 1000),
    tools: result.tools.map(call => call.name),
    filesChanged: changed.split(/\r?\n/).filter(line => line.trim() !== ''),
    reply: result.lastMessage,
    stderr: stderr.slice(-2000),
  }
  if (!options.keep) rmSync(work, { recursive: true, force: true })
  else record.workspace = work
  return record
}

function resolveEnv(env, work) {
  return Object.fromEntries(Object.entries(env).map(([key, value]) => [key, key.endsWith('_DIR') && typeof value === 'string' ? resolve(work, value) : String(value)]))
}

// ---------------------------------------------------------------------------
// Command line.

export function parseArgs(argv) {
  const options = { cases: [], runs: 3, judgeVotes: 1, baseline: false, noJudge: false, keep: false, selfCheck: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      return next
    }
    if (arg === '--case') options.cases.push(value())
    else if (arg === '--runs') options.runs = Number(value())
    else if (arg === '--baseline') options.baseline = true
    else if (arg === '--model') options.model = value()
    else if (arg === '--judge-model') options.judgeModel = value()
    else if (arg === '--judge-votes') options.judgeVotes = Number(value())
    else if (arg === '--no-judge') options.noJudge = true
    else if (arg === '--timeout') options.timeout = Number(value())
    else if (arg === '--reply') options.reply = value()
    else if (arg === '--trace') options.trace = value()
    else if (arg === '--keep') options.keep = true
    else if (arg === '--self-check') options.selfCheck = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`Unknown option: ${arg}`)
  }
  return options
}

function cliVersion() {
  try {
    const [command, argv] = copilotCommand(['--version'])
    return spawnSync(command, argv, { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0] || 'unknown'
  } catch {
    return 'unknown'
  }
}

function printCase(name, runs) {
  for (const [index, run] of runs.entries()) {
    console.log(`${name} run ${index + 1}: ${run.passed ? 'PASS' : 'FAIL'} (score ${run.score.toFixed(2)}${run.model ? `, model ${run.model}` : ''})`)
    for (const entry of run.graders) {
      const verdict = entry.skipped ? 'SKIP' : entry.passed ? 'pass' : 'FAIL'
      console.log(`    ${verdict.padEnd(4)} ${entry.name}: ${entry.skipped ?? entry.explanation}`)
    }
  }
}

/** Grades the saved replies in fixtures/: `<case>.good.md` must pass, `<case>.bad.md` must fail. */
export async function selfCheck(fixturesDir = FIXTURES_DIR) {
  const problems = []
  let checked = 0
  for (const file of readdirSync(fixturesDir).filter(name => /\.(good|bad)\.md$/.test(name)).sort()) {
    const [, caseName, kind] = file.match(/^(.+)\.(good|bad)\.md$/)
    const kase = loadCase(caseName)
    const tracePath = join(fixturesDir, `${caseName}.${kind}.jsonl`)
    const result = existsSync(tracePath)
      ? parseCopilotEvents(readFileSync(tracePath, 'utf8'))
      : { lastMessage: readFileSync(join(fixturesDir, file), 'utf8'), allMessages: readFileSync(join(fixturesDir, file), 'utf8'), tools: undefined }
    const graded = await grade(kase, result, { noJudge: true })
    const scored = graded.graders.filter(entry => !entry.skipped)
    const failed = scored.filter(entry => !entry.passed).map(entry => entry.name)
    checked += 1
    if (kind === 'good' && failed.length > 0) problems.push(`${file}: a good reply failed ${failed.join(', ')}`)
    if (kind === 'bad' && failed.length === 0) problems.push(`${file}: a bad reply passed every code grader`)
    console.log(`${kind === 'bad' ? (failed.length > 0 ? 'ok  ' : 'BAD ') : failed.length === 0 ? 'ok  ' : 'BAD '} ${file}: ${failed.length === 0 ? 'all code graders pass' : `fails ${failed.join(', ')}`}`)
  }
  return { checked, problems }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 21).map(line => line.replace(/^\/\/ ?/, '')).join('\n'))
    return
  }
  if (options.selfCheck) {
    const { checked, problems } = await selfCheck()
    console.log(problems.length === 0 ? `Self-check passed (${checked} saved replies).` : problems.join('\n'))
    process.exitCode = problems.length === 0 ? 0 : 1
    return
  }

  const all = listCases()
  const names = options.cases.length === 0 ? all : all.filter(name => options.cases.some(glob => globToRegex(glob).test(name)))
  if (names.length === 0) throw new Error(`No cases match ${options.cases.join(', ')}. Cases: ${all.join(', ')}`)

  const judgeHome = options.noJudge ? undefined : makeCopilotHome(false)
  options.judgeEnv = judgeHome?.env

  if (options.reply) {
    if (names.length !== 1) throw new Error('--reply needs exactly one --case')
    const kase = loadCase(names[0])
    const reply = readFileSync(options.reply, 'utf8')
    const result = options.trace ? parseCopilotEvents(readFileSync(options.trace, 'utf8')) : { lastMessage: reply, allMessages: reply, tools: undefined }
    if (options.trace && options.reply) result.lastMessage = reply
    const graded = await grade(kase, result, options)
    printCase(kase.name, [graded])
    process.exitCode = graded.passed ? 0 : 1
    return
  }

  const copilotHome = makeCopilotHome(!options.baseline)
  const report = {
    startedAt: new Date().toISOString(),
    copilotVersion: cliVersion(),
    arm: options.baseline ? 'without plugin' : 'with plugin',
    runsPerCase: options.runs,
    cases: [],
  }
  try {
    for (const name of names) {
      const kase = loadCase(name)
      const runs = []
      for (let i = 0; i < options.runs; i++) {
        console.error(`Running ${name} (${i + 1}/${options.runs}) ...`)
        runs.push(await runOnce(kase, options, copilotHome))
      }
      printCase(name, runs)
      report.cases.push({ name, passRate: runs.filter(run => run.passed).length / runs.length, meanScore: runs.reduce((sum, run) => sum + run.score, 0) / runs.length, runs })
    }
  } finally {
    rmSync(copilotHome.home, { recursive: true, force: true })
    if (judgeHome) rmSync(judgeHome.home, { recursive: true, force: true })
  }

  report.models = [...new Set(report.cases.flatMap(entry => entry.runs.map(run => run.model)))]
  const outDir = join(HERE, 'results', report.startedAt.replace(/[:.]/g, '-'))
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  const lines = [
    `# Copilot eval report (${report.arm})`,
    '',
    `Started ${report.startedAt}. Copilot CLI ${report.copilotVersion}. Models: ${report.models.join(', ')}.`,
    '',
    '| Case | Pass rate | Mean score |',
    '|:-|:-|:-|',
    ...report.cases.map(entry => `| ${entry.name} | ${Math.round(entry.passRate * 100)}% (${entry.runs.filter(run => run.passed).length}/${entry.runs.length}) | ${entry.meanScore.toFixed(2)} |`),
  ]
  writeFileSync(join(outDir, 'report.md'), `${lines.join('\n')}\n`)
  console.log(`\nReport: ${join(outDir, 'report.md')}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(error => {
    console.error(error.message)
    process.exitCode = 2
  })
}

