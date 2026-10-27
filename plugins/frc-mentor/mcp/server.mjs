// The FRC Mentor's MCP server, used by both Claude Code and GitHub Copilot.
// Tools: file_feedback (files a mentor-feedback issue with the GitHub CLI) and
// notes_read / notes_write / notes_forget (the student's notes, kept on this computer).
// It speaks MCP over stdio: one JSON-RPC message per line. No dependencies, so it runs
// on whatever Node the student has.

import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const SERVER_NAME = 'frc-mentor'
// The plugin's own version, so it never drifts from plugin.json.
const SERVER_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version ?? 'unknown'
  } catch {
    return 'unknown'
  }
})()
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

// ---------------------------------------------------------------------------
// file_feedback: the same behavior and messages as the old Claude Code mod tool.

const FEEDBACK_REPO = 'RoboLancers/frc-mentor'
const FEEDBACK_LABEL = 'mentor-feedback'
export const FEEDBACK_FORM_URL = `https://github.com/${FEEDBACK_REPO}/issues/new?template=mentor-feedback.yml`
const FEEDBACK_TITLE_PREFIX = 'Mentor feedback: '
const FEEDBACK_MAX_TITLE = 120
const FEEDBACK_MAX_BODY = 20000
const GH_TIMEOUT_MS = 30000

/** The program that files issues. Tests point FRC_MENTOR_GH_ARGV at a fake `gh` (a JSON array). */
function ghArgv() {
  try {
    const argv = JSON.parse(process.env.FRC_MENTOR_GH_ARGV ?? '')
    if (Array.isArray(argv) && argv.length > 0 && argv.every(part => typeof part === 'string')) {
      return argv
    }
  } catch {
    // Not set, or not JSON: use the real gh.
  }
  return ['gh']
}

/** Runs a program without a shell, so nothing in the title or body is ever read as a command. */
function run(argv, stdin, timeoutMs) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout.on('data', chunk => (stdout += chunk))
    child.stderr.on('data', chunk => (stderr += chunk))
    child.on('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolvePromise({ exitCode: code ?? 1, stdout, stderr })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(stdin)
  })
}

export async function fileFeedback(input) {
  const rawTitle = typeof input?.title === 'string' ? input.title.trim() : ''
  const body = typeof input?.body === 'string' ? input.body.trim() : ''
  if (rawTitle === '' || body === '') {
    return 'Not filed: the report needs both a title and a body.'
  }
  const title = (rawTitle.startsWith(FEEDBACK_TITLE_PREFIX) ? rawTitle : FEEDBACK_TITLE_PREFIX + rawTitle).slice(0, FEEDBACK_MAX_TITLE)
  const fallback = ` Paste the report into the form instead: ${FEEDBACK_FORM_URL}, or give it to a mentor.`
  const argv = [
    ...ghArgv(),
    'issue', 'create', '--repo', FEEDBACK_REPO, '--title', title, '--label', FEEDBACK_LABEL, '--body-file', '-',
  ]
  try {
    const { exitCode, stdout, stderr } = await run(argv, body.slice(0, FEEDBACK_MAX_BODY), GH_TIMEOUT_MS)
    if (exitCode === 0) {
      const url = stdout.trim().split(/\s+/).find(word => word.startsWith('https://')) ?? stdout.trim()
      return `Filed: ${url}`
    }
    const reason = stderr.trim().split(/\r?\n/)[0] || `gh exited with code ${exitCode}`
    return `Not filed: ${reason}.${fallback}`
  } catch {
    return `Not filed: the GitHub CLI (gh) isn't installed or couldn't start on this computer.${fallback}`
  }
}

// ---------------------------------------------------------------------------
// Student notes. One fixed folder on this computer, shared by Claude Code and Copilot:
// short topic files plus MEMORY.md, a one-line-per-topic index that this server keeps.

const INDEX_FILE = 'MEMORY.md'
// Marks that old Claude Code notes were already copied in, so forgetting everything
// never brings them back.
const IMPORTED_MARKER = '.imported-from-claude-code'
const TOPIC_NAME = /^[a-z0-9][a-z0-9 _-]{0,59}$/i
const MAX_NOTE_CHARS = 4000
const MAX_SUMMARY_CHARS = 150
const MAX_TOTAL_CHARS = 40000
const MAX_TOPICS = 30

// Tests and evals move the notes folder. `claude plugin eval` only passes EVAL_* variables
// from a case, so the EVAL_ spelling works too, and wins, so a case's own folder beats the shell's.
function notesDirOverride() {
  return process.env.EVAL_FRC_MENTOR_NOTES_DIR || process.env.FRC_MENTOR_NOTES_DIR || ''
}

export function notesDir() {
  const configured = notesDirOverride()
  return configured ? resolve(configured) : join(homedir(), '.frc-mentor', 'notes')
}

/** Where Claude Code kept notes before 0.8.0 (`memory: user` on the mentor agent). */
function oldNotesDirs() {
  const base = join(homedir(), '.claude', 'agent-memory')
  return [join(base, 'frc-mentor-mentor'), join(base, 'mentor')]
}

/** Turns a topic name into its file name, or explains why the name isn't allowed. */
export function topicFile(topic) {
  if (typeof topic !== 'string' || topic.trim() === '') {
    return { error: 'The topic needs a name, for example "command requirements".' }
  }
  const name = topic.trim()
  if (!TOPIC_NAME.test(name)) {
    return {
      error:
        'Topic names are plain words: letters, numbers, spaces, - and _, up to 60 characters, ' +
        'with no folders (/ or \\), no "..", and no file extension.',
    }
  }
  // Underscores stay, so topic files copied from Claude Code (`project_progress.md`) keep working.
  const slug = name.toLowerCase().replace(/ +/g, '-').replace(/-+/g, '-').replace(/-$/, '')
  if (slug === 'memory') {
    return { error: '"memory" is reserved for the index. Pick another topic name.' }
  }
  return { slug, file: `${slug}.md` }
}

/** The topic's file as it's spelled on disk (old notes may use capitals), or the new spelling. */
function existingFile(dir, file) {
  return topicFiles(dir).find(name => name.toLowerCase() === file) ?? file
}

function topicFiles(dir) {
  if (!existsSync(dir)) {
    return []
  }
  return readdirSync(dir).filter(name => name.endsWith('.md') && name !== INDEX_FILE && TOPIC_NAME.test(name.slice(0, -3)))
}

function readIndex(dir) {
  const path = join(dir, INDEX_FILE)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

/** Index lines keyed by file name, in order. A line looks like `- [topic](topic.md) — summary`. */
function parseIndex(text) {
  const entries = []
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/\]\(([^)]+\.md)\)/)
    if (match) {
      entries.push({ file: match[1], line: line.trimEnd() })
    }
  }
  return entries
}

function writeAtomic(path, text) {
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, path)
}

function writeIndex(dir, entries) {
  const lines = entries.map(entry => entry.line)
  writeAtomic(join(dir, INDEX_FILE), lines.length > 0 ? `${lines.join('\n')}\n` : '')
}

function totalChars(dir, exceptFile) {
  return topicFiles(dir)
    .filter(name => name !== exceptFile)
    .reduce((sum, name) => sum + readFileSync(join(dir, name), 'utf8').trimEnd().length, 0)
}

/** On first use, copies notes Claude Code kept before 0.8.0. Returns a sentence saying so, or ''. */
// Tests and evals set FRC_MENTOR_NOTES_DIR; they must never pull in this computer's real notes.
function mayImport() {
  return notesDirOverride() === '' || process.env.FRC_MENTOR_IMPORT_OLD_NOTES === '1'
}

function importOldNotes(dir) {
  if (!mayImport()) {
    return ''
  }
  const markerPath = join(dir, IMPORTED_MARKER)
  if (existsSync(markerPath) || topicFiles(dir).length > 0 || readIndex(dir).trim() !== '') {
    return ''
  }
  for (const oldDir of oldNotesDirs()) {
    if (!existsSync(oldDir)) {
      continue
    }
    const files = readdirSync(oldDir).filter(name => name.endsWith('.md') && statSync(join(oldDir, name)).isFile())
    if (files.length === 0) {
      continue
    }
    mkdirSync(dir, { recursive: true })
    for (const name of files) {
      copyFileSync(join(oldDir, name), join(dir, name))
    }
    writeFileSync(markerPath, `Copied from ${oldDir} on ${new Date().toISOString().slice(0, 10)}.\n`, 'utf8')
    return `(First run: copied ${files.length} note file(s) from the old Claude Code notes folder, ${oldDir}. That folder was left in place; a mentor can delete it after checking.)\n\n`
  }
  // Nothing to import. Mark it so a later "forget everything" can't bring old notes back.
  mkdirSync(dir, { recursive: true })
  writeFileSync(markerPath, 'No old notes found.\n', 'utf8')
  return ''
}

export function notesRead(input) {
  const dir = notesDir()
  const imported = importOldNotes(dir)
  if (input?.topic === undefined || input?.topic === null || input?.topic === '') {
    const index = readIndex(dir).trim()
    return { text: `${imported}${index === '' ? 'No notes yet.' : `Notes index (${INDEX_FILE}):\n${index}`}` }
  }
  const topic = topicFile(input.topic)
  if (topic.error) {
    return { text: topic.error, isError: true }
  }
  const path = join(dir, existingFile(dir, topic.file))
  if (!existsSync(path)) {
    return { text: `${imported}No note named "${input.topic}". Call notes_read with no topic to see the index.` }
  }
  return { text: `${imported}${readFileSync(path, 'utf8')}` }
}

export function notesWrite(input) {
  const topic = topicFile(input?.topic)
  if (topic.error) {
    return { text: topic.error, isError: true }
  }
  const content = typeof input?.content === 'string' ? input.content.trim() : ''
  const summary = typeof input?.summary === 'string' ? input.summary.trim() : ''
  if (content === '') {
    return { text: 'Not saved: the note is empty. To remove a topic, use notes_forget.', isError: true }
  }
  if (summary === '' || /[\r\n]/.test(summary) || summary.length > MAX_SUMMARY_CHARS) {
    return { text: `Not saved: the summary must be one line of up to ${MAX_SUMMARY_CHARS} characters.`, isError: true }
  }
  if (content.length > MAX_NOTE_CHARS) {
    return { text: `Not saved: a note can be at most ${MAX_NOTE_CHARS} characters (this one is ${content.length}). Summarize older entries.`, isError: true }
  }
  if (content.includes('```')) {
    return { text: 'Not saved: notes never contain code. Describe the concept instead.', isError: true }
  }
  const dir = notesDir()
  importOldNotes(dir)
  mkdirSync(dir, { recursive: true })
  const existing = topicFiles(dir)
  topic.file = existingFile(dir, topic.file)
  if (!existing.includes(topic.file) && existing.length >= MAX_TOPICS) {
    return { text: `Not saved: there are already ${MAX_TOPICS} topics. Merge or forget old ones first.`, isError: true }
  }
  if (totalChars(dir, topic.file) + content.length > MAX_TOTAL_CHARS) {
    return { text: `Not saved: all notes together can be at most ${MAX_TOTAL_CHARS} characters. Merge or summarize older topics first.`, isError: true }
  }
  writeAtomic(join(dir, topic.file), `${content}\n`)
  const entries = parseIndex(readIndex(dir)).filter(entry => entry.file !== topic.file)
  entries.push({ file: topic.file, line: `- [${input.topic.trim()}](${topic.file}) — ${summary}` })
  writeIndex(dir, entries)
  return { text: `Saved "${input.topic.trim()}".` }
}

export function notesForget(input) {
  const dir = notesDir()
  importOldNotes(dir)
  const wantsAll = input?.topic === undefined || input?.topic === null || input?.topic === ''
  if (wantsAll) {
    for (const name of topicFiles(dir)) {
      rmSync(join(dir, name))
    }
    if (existsSync(join(dir, INDEX_FILE))) {
      rmSync(join(dir, INDEX_FILE))
    }
    const leftover = mayImport() && oldNotesDirs().find(old => existsSync(old) && readdirSync(old).some(name => name.endsWith('.md')))
    const note = leftover ? ` The old Claude Code notes folder (${leftover}) still has files; a mentor can delete it.` : ''
    return { text: `Forgot everything. The notes folder is empty.${note}` }
  }
  const topic = topicFile(input.topic)
  if (topic.error) {
    return { text: topic.error, isError: true }
  }
  topic.file = existingFile(dir, topic.file)
  const path = join(dir, topic.file)
  if (!existsSync(path)) {
    return { text: `No note named "${input.topic}".` }
  }
  rmSync(path)
  writeIndex(dir, parseIndex(readIndex(dir)).filter(entry => entry.file !== topic.file))
  return { text: `Forgot "${input.topic.trim()}".` }
}

// ---------------------------------------------------------------------------
// MCP plumbing.

const TOOLS = [
  {
    name: 'file_feedback',
    description:
      "Files a mentor-feedback report as an issue in the team's frc-mentor GitHub repo. " +
      'Only call this after showing the person the full report and getting a yes. ' +
      'title: a short summary (the "Mentor feedback: " prefix is added for you). ' +
      'body: the report in Markdown, with no names or personal details. ' +
      'Returns "Filed: <url>" or "Not filed: <reason>" with the form link to use instead.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short summary of what was wrong' },
        body: { type: 'string', description: 'The full report, in Markdown' },
      },
      required: ['title', 'body'],
    },
    run: async input => ({ text: await fileFeedback(input) }),
  },
  {
    name: 'notes_read',
    description:
      "Reads the mentor's notes about this student's coding growth, kept on this computer. " +
      'Call it with no topic before your first reply in a conversation to get the index, ' +
      'then with a topic name to read that topic.',
    inputSchema: {
      type: 'object',
      properties: { topic: { type: 'string', description: 'A topic name from the index. Leave out to get the index.' } },
    },
    annotations: { readOnlyHint: true },
    run: async input => notesRead(input),
  },
  {
    name: 'notes_write',
    description:
      'Saves one topic of notes about the student\'s coding growth, replacing that topic\'s earlier text ' +
      '(read it first and merge). Coding growth only: never names, personal details, judgments, other people, code, or secrets. ' +
      `topic: plain words, no folders or extensions. content: dated, short (up to ${MAX_NOTE_CHARS} characters). ` +
      'summary: the one-line index entry.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Plain-words topic name, for example "command requirements"' },
        content: { type: 'string', description: 'The whole note for this topic, in Markdown, with dated entries' },
        summary: { type: 'string', description: 'One line for the index' },
      },
      required: ['topic', 'content', 'summary'],
    },
    run: async input => notesWrite(input),
  },
  {
    name: 'notes_forget',
    description:
      "Deletes one topic from the student's notes, or every note when no topic is given. " +
      'Use when the student asks you to forget.',
    inputSchema: {
      type: 'object',
      properties: { topic: { type: 'string', description: 'The topic to forget. Leave out to forget everything.' } },
    },
    annotations: { destructiveHint: true },
    run: async input => notesForget(input),
  },
]

export async function handle(message) {
  const { id, method, params } = message ?? {}
  const reply = result => ({ jsonrpc: '2.0', id, result })
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } })
  const isNotification = id === undefined || id === null

  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      })
    }
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ run: _run, ...tool }) => tool) })
    case 'tools/call': {
      const tool = TOOLS.find(candidate => candidate.name === params?.name)
      if (!tool) {
        return fail(-32602, `Unknown tool: ${params?.name}`)
      }
      try {
        const { text, isError } = await tool.run(params?.arguments ?? {})
        return reply({ content: [{ type: 'text', text }], isError: isError === true })
      } catch (error) {
        const fallback = tool.name === 'file_feedback' ? ` Paste the report into the form instead: ${FEEDBACK_FORM_URL}` : ''
        return reply({ content: [{ type: 'text', text: `Something went wrong: ${error?.message ?? error}.${fallback}` }], isError: true })
      }
    }
    default:
      return isNotification ? undefined : fail(-32601, `Method not found: ${method}`)
  }
}

function main() {
  const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)
  const lines = createInterface({ input: process.stdin })
  lines.on('line', async line => {
    if (line.trim() === '') {
      return
    }
    let message
    try {
      message = JSON.parse(line)
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    const response = await handle(message)
    if (response) {
      send(response)
    }
  })
}

// Run only when started as a program, not when a test imports it.
// Node gives import.meta.url with links resolved, but argv[1] as typed, so compare real paths.
// Otherwise a path through a symlink (PLUGIN_ROOT in a Codespace, an installed-plugin link)
// would start a server that never answers, and the notes and feedback tools would vanish.
function isMain() {
  if (!process.argv[1]) {
    return false
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))
  } catch {
    return false
  }
}

if (isMain()) {
  main()
}
