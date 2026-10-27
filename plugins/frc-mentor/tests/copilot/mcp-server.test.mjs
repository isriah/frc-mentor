// Unit tests for the FRC Mentor MCP server (file_feedback and the notes tools).
// Each test starts the real server over stdio, with its own temp home and notes folder.
// Run with: node --test "plugins/frc-mentor/tests/copilot/*.test.mjs"
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const SERVER = fileURLToPath(new URL('../../mcp/server.mjs', import.meta.url))
const FORM = 'issues/new?template=mentor-feedback.yml'

// Every temp folder goes under one root, removed when the file's tests finish.
const SCRATCH = mkdtempSync(join(tmpdir(), 'frc-mentor-tests-'))
after(() => rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 5 }))

/** Starts the server with a temp home. Returns call(name, args) → text, plus the folders. */
async function startServer(extraEnv = {}, { seedOldNotes } = {}) {
  const home = mkdtempSync(join(SCRATCH, 'frc-mentor-home-'))
  const notes = join(home, 'notes-under-test')
  if (seedOldNotes) {
    const old = join(home, '.claude', 'agent-memory', 'frc-mentor-mentor')
    mkdirSync(old, { recursive: true })
    for (const [name, text] of Object.entries(seedOldNotes)) {
      writeFileSync(join(old, name), text)
    }
  }
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, HOME: home, USERPROFILE: home, FRC_MENTOR_NOTES_DIR: notes, ...extraEnv },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const pending = new Map()
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line)
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  })
  let nextId = 1
  const request = (method, params) =>
    new Promise(resolve => {
      const id = nextId++
      pending.set(id, resolve)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
  const call = async (name, args = {}) => {
    const response = await request('tools/call', { name, arguments: args })
    return { text: response.result.content.map(part => part.text).join(''), isError: response.result.isError }
  }
  const stop = () => child.kill()
  return { init, request, call, stop, home, notes }
}

/** A fake gh: records its argv and stdin to a file, then acts as told. */
function fakeGh(home, { exitCode = 0, stdout = '', stderr = '' }) {
  const script = join(home, 'fake-gh.mjs')
  const record = join(home, 'gh-call.json')
  writeFileSync(
    script,
    `import { writeFileSync } from 'node:fs'
let stdin = ''
for await (const chunk of process.stdin) stdin += chunk
writeFileSync(${JSON.stringify(record)}, JSON.stringify({ argv: process.argv.slice(2), stdin }))
process.stdout.write(${JSON.stringify(stdout)})
process.stderr.write(${JSON.stringify(stderr)})
process.exit(${exitCode})
`,
  )
  return {
    env: { FRC_MENTOR_GH_ARGV: JSON.stringify([process.execPath, script]) },
    recorded: () => (existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : undefined),
  }
}

function withServer(name, fn, options) {
  test(name, async () => {
    const server = await startServer(options?.env?.(), options)
    try {
      await fn(server)
    } finally {
      server.stop()
    }
  })
}

// --- MCP basics -----------------------------------------------------------

withServer('initialize names the server and offers tools', async ({ init, request }) => {
  assert.equal(init.result.serverInfo.name, 'frc-mentor')
  assert.equal(init.result.protocolVersion, '2025-06-18')
  const list = await request('tools/list', {})
  assert.deepEqual(list.result.tools.map(tool => tool.name).sort(), ['file_feedback', 'notes_forget', 'notes_read', 'notes_write'])
  const unknown = await request('tools/call', { name: 'write_file', arguments: {} })
  assert.ok(unknown.error)
})

// --- file_feedback ---------------------------------------------------------

test('file_feedback files with gh and returns the issue link', async () => {
  const scratch = mkdtempSync(join(SCRATCH, 'frc-mentor-gh-'))
  const gh = fakeGh(scratch, { stdout: 'https://github.com/RoboLancers/frc-mentor/issues/7\n' })
  const live = await startServer(gh.env)
  try {
    const { text } = await live.call('file_feedback', { title: 'Recommended Thread.sleep', body: 'Category: Technically wrong' })
    assert.equal(text, 'Filed: https://github.com/RoboLancers/frc-mentor/issues/7')
    const call = gh.recorded()
    assert.deepEqual(call.argv, [
      'issue', 'create', '--repo', 'RoboLancers/frc-mentor',
      '--title', 'Mentor feedback: Recommended Thread.sleep',
      '--label', 'mentor-feedback', '--body-file', '-',
    ])
    assert.equal(call.stdin, 'Category: Technically wrong')
  } finally {
    live.stop()
  }
})

test('file_feedback falls back to the form link when gh fails', async () => {
  const scratch = mkdtempSync(join(SCRATCH, 'frc-mentor-gh-'))
  const gh = fakeGh(scratch, { exitCode: 1, stderr: 'HTTP 404: Not Found\n' })
  const server = await startServer(gh.env)
  try {
    const { text } = await server.call('file_feedback', { title: 'x', body: 'y' })
    assert.match(text, /^Not filed: HTTP 404: Not Found\./)
    assert.ok(text.includes(FORM))
  } finally {
    server.stop()
  }
})

withServer(
  'file_feedback says gh is not installed when it cannot start',
  async ({ call }) => {
    const { text } = await call('file_feedback', { title: 'x', body: 'y' })
    assert.match(text, /^Not filed: the GitHub CLI \(gh\) isn't installed/)
    assert.ok(text.includes(FORM))
  },
  { env: () => ({ FRC_MENTOR_GH_ARGV: JSON.stringify(['frc-mentor-no-such-program']) }) },
)

test('file_feedback refuses an empty title or body without running gh', async () => {
  const scratch = mkdtempSync(join(SCRATCH, 'frc-mentor-gh-'))
  const gh = fakeGh(scratch, { stdout: 'https://example.invalid/1' })
  const server = await startServer(gh.env)
  try {
    assert.match((await server.call('file_feedback', { title: '', body: 'y' })).text, /^Not filed: the report needs both/)
    assert.match((await server.call('file_feedback', { title: 'x', body: '   ' })).text, /^Not filed: the report needs both/)
    assert.match((await server.call('file_feedback', {})).text, /^Not filed/)
    assert.equal(gh.recorded(), undefined)
  } finally {
    server.stop()
  }
})

test('file_feedback keeps one title prefix and applies the length limits', async () => {
  const scratch = mkdtempSync(join(SCRATCH, 'frc-mentor-gh-'))
  const gh = fakeGh(scratch, { stdout: 'https://github.com/RoboLancers/frc-mentor/issues/8' })
  const server = await startServer(gh.env)
  try {
    await server.call('file_feedback', { title: 'Mentor feedback: already prefixed', body: 'b' })
    assert.equal(gh.recorded().argv[5], 'Mentor feedback: already prefixed')

    await server.call('file_feedback', { title: 'x'.repeat(300), body: 'y'.repeat(25000) })
    const call = gh.recorded()
    assert.equal(call.argv[5].length, 120)
    assert.ok(call.argv[5].startsWith('Mentor feedback: '))
    assert.equal(call.stdin.length, 20000)
  } finally {
    server.stop()
  }
})

test('file_feedback passes shell characters through as plain text', async () => {
  // No shell runs, so these reach gh unchanged instead of running as commands.
  const scratch = mkdtempSync(join(SCRATCH, 'frc-mentor-gh-'))
  const gh = fakeGh(scratch, { stdout: 'https://github.com/RoboLancers/frc-mentor/issues/9' })
  const server = await startServer(gh.env)
  try {
    await server.call('file_feedback', { title: 'a; rm -rf / && echo $(whoami) | x', body: 'b' })
    assert.equal(gh.recorded().argv[5], 'Mentor feedback: a; rm -rf / && echo $(whoami) | x')
  } finally {
    server.stop()
  }
})

// --- notes -----------------------------------------------------------------

withServer('notes: empty at first', async ({ call }) => {
  assert.equal((await call('notes_read')).text, 'No notes yet.')
})

withServer('notes: write then read back, and the index lists topics', async ({ call, notes }) => {
  assert.equal((await call('notes_write', { topic: 'command requirements', content: '2026-10-25: forgot addRequirements in IntakeCommand', summary: 'still learning requirements' })).text, 'Saved "command requirements".')
  await call('notes_write', { topic: 'PID', content: '2026-10-25: understands kP', summary: 'kP solid, kD next' })

  assert.equal((await call('notes_read', { topic: 'command requirements' })).text, '2026-10-25: forgot addRequirements in IntakeCommand\n')
  const index = (await call('notes_read')).text
  assert.match(index, /\[command requirements\]\(command-requirements\.md\) — still learning requirements/)
  assert.match(index, /\[PID\]\(pid\.md\) — kP solid, kD next/)
  assert.deepEqual(readdirSync(notes).filter(name => !name.startsWith('.')).sort(), ['MEMORY.md', 'command-requirements.md', 'pid.md'])

  // Rewriting a topic replaces it and keeps one index line.
  await call('notes_write', { topic: 'PID', content: '2026-10-26: kD too', summary: 'kD done' })
  const again = (await call('notes_read')).text
  assert.equal(again.match(/pid\.md/g).length, 1)
  assert.match(again, /kD done/)
  assert.equal((await call('notes_read', { topic: 'pid' })).text, '2026-10-26: kD too\n')
})

withServer('notes: forget one, then forget all', async ({ call, notes }) => {
  await call('notes_write', { topic: 'a', content: 'one', summary: 's' })
  await call('notes_write', { topic: 'b', content: 'two', summary: 's' })
  assert.equal((await call('notes_forget', { topic: 'a' })).text, 'Forgot "a".')
  assert.doesNotMatch((await call('notes_read')).text, /\(a\.md\)/)
  assert.match((await call('notes_read', { topic: 'a' })).text, /No note named "a"/)

  assert.match((await call('notes_forget')).text, /^Forgot everything/)
  assert.equal((await call('notes_read')).text, 'No notes yet.')
  assert.deepEqual(readdirSync(notes).filter(name => name.endsWith('.md')), [])
})

withServer('notes: unsafe topic names are refused', async ({ call, home }) => {
  for (const topic of ['../escape', '..', 'a/b', 'a\\b', 'notes.md', 'x.txt', '/etc/passwd', 'C:\\x', '', ' ', 'MEMORY', 'memory', 'x'.repeat(61), '.hidden']) {
    const write = await call('notes_write', { topic, content: 'c', summary: 's' })
    assert.equal(write.isError, true, `write should refuse ${JSON.stringify(topic)}`)
  }
  for (const topic of ['../escape', 'a/b', 'a\\b', 'x.md']) {
    assert.equal((await call('notes_read', { topic })).isError, true)
    assert.equal((await call('notes_forget', { topic })).isError, true)
  }
  // Nothing landed outside the notes folder.
  assert.deepEqual(readdirSync(home).filter(name => name !== 'notes-under-test'), [])
})

withServer('notes: size limits, one-line summaries, and no code', async ({ call }) => {
  assert.equal((await call('notes_write', { topic: 'big', content: 'x'.repeat(4001), summary: 's' })).isError, true)
  assert.equal((await call('notes_write', { topic: 'ok', content: 'x'.repeat(4000), summary: 's' })).isError, false)
  assert.equal((await call('notes_write', { topic: 'two lines', content: 'c', summary: 'a\nb' })).isError, true)
  assert.equal((await call('notes_write', { topic: 'long summary', content: 'c', summary: 's'.repeat(151) })).isError, true)
  assert.equal((await call('notes_write', { topic: 'no summary', content: 'c' })).isError, true)
  assert.equal((await call('notes_write', { topic: 'empty', content: '  ', summary: 's' })).isError, true)
  assert.equal((await call('notes_write', { topic: 'code', content: 'they wrote\n```java\nint x;\n```', summary: 's' })).isError, true)

  // The total limit: ten 4,000-character topics fill it.
  for (let i = 1; i < 10; i++) {
    assert.equal((await call('notes_write', { topic: `t${i}`, content: 'y'.repeat(4000), summary: 's' })).isError, false)
  }
  const over = await call('notes_write', { topic: 'one more', content: 'z', summary: 's' })
  assert.equal(over.isError, true)
  assert.match(over.text, /all notes together/)
  // Replacing an existing topic with the same size still fits.
  assert.equal((await call('notes_write', { topic: 't1', content: 'w'.repeat(4000), summary: 's' })).isError, false)
})

withServer('notes: topic count limit', async ({ call }) => {
  for (let i = 0; i < 30; i++) {
    assert.equal((await call('notes_write', { topic: `topic ${i}`, content: 'c', summary: 's' })).isError, false)
  }
  assert.match((await call('notes_write', { topic: 'topic 30', content: 'c', summary: 's' })).text, /already 30 topics/)
})

withServer(
  'notes: old Claude Code notes are copied once, and forgetting does not bring them back',
  async ({ call, home, notes }) => {
    const first = (await call('notes_read')).text
    assert.match(first, /copied 2 note file\(s\) from the old Claude Code notes folder/)
    assert.match(first, /\[Project progress\]\(project_progress\.md\)/)
    assert.equal((await call('notes_read', { topic: 'project_progress' })).text, 'reviewed the elevator\n')

    // The old folder stays in place.
    assert.ok(existsSync(join(home, '.claude', 'agent-memory', 'frc-mentor-mentor', 'MEMORY.md')))

    // Second read: no copy notice.
    assert.doesNotMatch((await call('notes_read')).text, /copied/)

    const forgot = (await call('notes_forget')).text
    assert.match(forgot, /old Claude Code notes folder .* still has files/)
    assert.equal((await call('notes_read')).text, 'No notes yet.')
    assert.deepEqual(readdirSync(notes).filter(name => name.endsWith('.md')), [])
  },
  {
    env: () => ({ FRC_MENTOR_IMPORT_OLD_NOTES: '1' }),
    seedOldNotes: {
      'MEMORY.md': '- [Project progress](project_progress.md) — elevator review done\n',
      'project_progress.md': 'reviewed the elevator\n',
    },
  },
)

withServer(
  'notes: no old notes means no copy, even later',
  async ({ call, home }) => {
    assert.equal((await call('notes_read')).text, 'No notes yet.')
    // Old notes that show up after the first run are not imported.
    const old = join(home, '.claude', 'agent-memory', 'mentor')
    mkdirSync(old, { recursive: true })
    writeFileSync(join(old, 'MEMORY.md'), '- [x](x.md) — y\n')
    assert.equal((await call('notes_read')).text, 'No notes yet.')
  },
  { env: () => ({ FRC_MENTOR_IMPORT_OLD_NOTES: '1' }) },
)

withServer(
  'notes: an overridden notes folder (tests, evals) never imports real old notes',
  async ({ call, notes }) => {
    assert.equal((await call('notes_read')).text, 'No notes yet.')
    assert.equal(existsSync(join(notes, 'secret.md')), false)
    assert.doesNotMatch((await call('notes_forget')).text, /old Claude Code/)
  },
  { seedOldNotes: { 'MEMORY.md': '- [secret](secret.md) — x\n', 'secret.md': 'x\n' } },
)

/** Sends one initialize request to the server at `path` and returns its reply, or null if none comes. */
function initializeAt(path) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'inherit'] })
    const timer = setTimeout(() => {
      child.kill()
      resolvePromise(null)
    }, 5000)
    createInterface({ input: child.stdout }).on('line', line => {
      clearTimeout(timer)
      child.kill()
      resolvePromise(JSON.parse(line))
    })
    child.on('error', reject)
    child.on('close', () => {
      clearTimeout(timer)
      resolvePromise(null)
    })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`)
  })
}

test('the server answers when started through a symlinked plugin folder', async () => {
  // A junction needs no admin rights on Windows; elsewhere the type is ignored.
  const link = join(SCRATCH, 'linked-plugin')
  symlinkSync(dirname(dirname(SERVER)), link, 'junction')
  const reply = await initializeAt(join(link, 'mcp', 'server.mjs'))
  assert.ok(reply, 'the server started through a symlink printed nothing')
  assert.equal(reply.result.serverInfo.name, 'frc-mentor')
})

test('the server reports the plugin version from plugin.json', async () => {
  const pluginJson = JSON.parse(readFileSync(new URL('../../.claude-plugin/plugin.json', import.meta.url), 'utf8'))
  const reply = await initializeAt(SERVER)
  assert.equal(reply.result.serverInfo.version, pluginJson.version)
})
