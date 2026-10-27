// Runs the exact `bash` hook commands from the plugin's hooks.json and from the repository guard
// that copilot/scripts/install-repo-guard.sh writes. VS Code runs a tool when a hook exits with
// anything but 0 or 2, so a guard that can't give a decision must exit 2, never 1 or silently.
// Skipped on Windows (the `powershell` entries run there; see edit-guard-ps.test.mjs).
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '')
const INSTALL_SCRIPT = join(PLUGIN_ROOT, '..', '..', 'copilot', 'scripts', 'install-repo-guard.sh')
const skip = process.platform === 'win32' ? 'bash hook entries are not used on Windows' : false

const SCRATCH = mkdtempSync(join(tmpdir(), 'frc-mentor-hooks-'))
after(() => rmSync(SCRATCH, { recursive: true, force: true }))

const SHELL_CALL = JSON.stringify({ toolName: 'bash', toolArgs: { command: 'ls' }, cwd: SCRATCH })
const READ_CALL = JSON.stringify({ toolName: 'view', toolArgs: { path: 'src/A.java' }, cwd: SCRATCH })

/** A PATH with fake `node` and `pwsh` that run `body`, then the system tools. */
function brokenPath(name, body) {
  const bin = mkdtempSync(join(SCRATCH, `${name}-`))
  for (const program of ['node', 'pwsh']) {
    writeFileSync(join(bin, program), `#!/bin/sh\n${body}\n`)
    chmodSync(join(bin, program), 0o755)
  }
  return `${bin}:/usr/bin:/bin`
}
const WORKING_PATH = `${dirname(process.execPath)}:/usr/bin:/bin`

function runHook(command, stdin, { cwd, path, env = {} }) {
  return spawnSync('bash', ['-c', command], { cwd, input: stdin, encoding: 'utf8', env: { PATH: path, ...env } })
}

function checkCommand(command, { cwd, env }) {
  const allowed = runHook(command, READ_CALL, { cwd, path: WORKING_PATH, env })
  assert.equal(allowed.status, 0, allowed.stderr)
  assert.deepEqual(JSON.parse(allowed.stdout), {})

  const denied = runHook(command, SHELL_CALL, { cwd, path: WORKING_PATH, env })
  assert.equal(denied.status, 0, denied.stderr)
  assert.equal(JSON.parse(denied.stdout).permissionDecision, 'deny')

  for (const [name, body] of [['crashes', 'exit 1'], ['silent', 'exit 0'], ['garbage-exit', 'echo oops >&2; exit 3']]) {
    const broken = runHook(command, READ_CALL, { cwd, path: brokenPath(name, body), env })
    assert.equal(broken.status, 2, `node/pwsh ${name}: expected exit 2, got ${broken.status}`)
    assert.equal(broken.stdout, '', `node/pwsh ${name}: printed a decision`)
  }
}

test("plugin hooks.json: the bash guard decides, and blocks with exit 2 when it can't", { skip }, () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'hooks.json'), 'utf8')).hooks
  // VS Code runs it from the workspace with PLUGIN_ROOT set.
  const workspace = mkdtempSync(join(SCRATCH, 'ws-'))
  checkCommand(hooks.preToolUse[0].bash, { cwd: workspace, env: { PLUGIN_ROOT } })
  // Copilot CLI runs it from the plugin folder; COPILOT_PLUGIN_ROOT alone must also work.
  checkCommand(hooks.preToolUse[0].bash, { cwd: workspace, env: { COPILOT_PLUGIN_ROOT: PLUGIN_ROOT } })
})

test('plugin hooks.json: the bash guard blocks when its files are missing', { skip }, () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'hooks.json'), 'utf8')).hooks
  const workspace = mkdtempSync(join(SCRATCH, 'ws-'))
  const result = runHook(hooks.preToolUse[0].bash, READ_CALL, { cwd: workspace, path: WORKING_PATH })
  assert.equal(result.status, 2)
})

test("repository guard: the bash guard decides, and blocks with exit 2 when it can't", { skip }, () => {
  const repo = mkdtempSync(join(SCRATCH, 'repo-'))
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0)
  const install = spawnSync('bash', [INSTALL_SCRIPT, repo], { encoding: 'utf8' })
  assert.equal(install.status, 0, install.stderr)
  const hooks = JSON.parse(readFileSync(join(repo, '.github', 'hooks', 'frc-mentor.json'), 'utf8')).hooks
  checkCommand(hooks.preToolUse[0].bash, { cwd: repo, env: {} })

  rmSync(join(repo, '.github', 'frc-mentor'), { recursive: true })
  const missing = runHook(hooks.preToolUse[0].bash, READ_CALL, { cwd: repo, path: WORKING_PATH })
  assert.equal(missing.status, 2)
})
