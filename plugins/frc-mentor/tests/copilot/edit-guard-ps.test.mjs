// Parity tests for the PowerShell guard (copilot/edit-guard.ps1). Each input goes through the
// Node guard's decide() and through the exact `powershell` command in hooks.json, and the
// decisions must match. Skipped when neither Windows PowerShell nor pwsh is installed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decide } from '../../copilot/edit-guard.mjs'

const PLUGIN_ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '')
const HOOKS = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'hooks.json'), 'utf8')).hooks
const GUARD_COMMAND = HOOKS.preToolUse[0].powershell
const RULE_COMMAND = HOOKS.userPromptSubmitted[0].powershell

function findPowerShell() {
  for (const exe of process.platform === 'win32' ? ['powershell.exe', 'pwsh'] : ['pwsh']) {
    const probe = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.Major'], { encoding: 'utf8' })
    if (probe.status === 0) {
      return exe
    }
  }
  return null
}
const POWERSHELL = findPowerShell()
const skip = POWERSHELL ? false : 'PowerShell is not installed'

function runPowerShell(command, stdin, { cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', command], { cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => (stdout += chunk))
    child.stderr.on('data', chunk => (stderr += chunk))
    child.on('error', reject)
    child.on('close', status => resolve({ status, stdout, stderr }))
    child.stdin.end(stdin)
  })
}

const ROOT = '/home/student/robot'
const WIN_ROOT = 'C:\\robot'
const P = PLUGIN_ROOT.replace(/\\/g, '/')
const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch', ''].join('\n')
const cli = (toolName, toolArgs, cwd = ROOT) => ({ toolName, toolArgs, cwd })
// VS Code sends no cwd; the guard then uses the folder it runs in (the plugin folder here).
const vscode = (tool_name, tool_input) => ({ tool_name, tool_input, hook_event_name: 'PreToolUse' })

const CASES = [
  cli('view', { path: 'src/A.java' }),
  cli('skill', {}),
  cli('bash', { command: 'ls' }),
  cli('powershell', { command: 'dir' }),
  cli('apply_patch', patch('*** Add File: ai-sandbox/demo.md', '+# hi')),
  cli('apply_patch', patch(`*** Add File: ${ROOT}/ai-sandbox/pid.html`, '+x')),
  cli('apply_patch', patch('*** Add File: ai-sandbox/demo.md', '+x', '*** Update File: src/Constants.java', '@@', '-a', '+b')),
  cli('apply_patch', patch('*** Add File: ai-sandbox/Intake.java', '+x')),
  cli('apply_patch', patch('*** Add File: ai-sandbox/../src/x.md', '+x')),
  cli('apply_patch', patch('*** Add File: src/ai-sandbox/x.md', '+x')),
  cli('apply_patch', patch('*** Update File: ai-sandbox/a.md', '*** Move to: src/a.md')),
  cli('apply_patch', patch('*** Delete File: ai-sandbox/old.md')),
  cli('apply_patch', patch('*** Delete File: src/Constants.java')),
  cli('apply_patch', patch('*** Add File: AI-Sandbox/demo.md', '+x')),
  cli('apply_patch', { input: patch('*** Add File: ai-sandbox/demo.md', '+x') }),
  cli('apply_patch', { input: patch('*** Add File: src/x.md', '+x') }),
  cli('apply_patch', ''),
  cli('apply_patch', patch()),
  cli('apply_patch', patch('*** Add File: ai-sandbox\\x.md', '+x'), WIN_ROOT),
  cli('apply_patch', patch('*** Add File: C:\\robot\\ai-sandbox\\x.md', '+x'), WIN_ROOT),
  cli('apply_patch', patch('*** Update File: C:\\robot\\src\\Robot.java'), WIN_ROOT),
  cli('create', { path: `${ROOT}/ai-sandbox/.gitignore`, file_text: '*' }),
  cli('create', { path: `${ROOT}/src/New.java` }),
  cli('create', { path: `${ROOT}/AI-SANDBOX/demo.MD` }),
  cli('create', { path: '/elsewhere/ai-sandbox/x.md' }),
  cli('create', { path: 'C:\\robot\\ai-sandbox\\a.svg' }, WIN_ROOT),
  cli('edit', { path: `${ROOT}/ai-sandbox/notes.txt` }),
  cli('edit', { path: `${ROOT}/src/Robot.java` }),
  cli('frc-mentor-notes_read', { topic: 'pid' }),
  cli('plugin_frc-mentor_frc-mentor-notes_write', {}),
  cli('frc-mentor-notes_delete_repo', {}),
  cli('notfrc-mentor-notes_read', {}),
  cli('frc-mentor-notes_read.sh', {}),
  cli('github-mcp-server-push_files', {}),
  cli('VIEW', {}),
  {},
  vscode('read_file', { filePath: `${P}/src/A.java` }),
  vscode('run_in_terminal', { command: 'ls' }),
  vscode('create_file', { filePath: `${P}/ai-sandbox/pid.md`, content: 'x' }),
  vscode('create_file', { filePath: `${P}/ai-sandbox/Intake.java` }),
  vscode('replace_string_in_file', { filePath: `${P}/src/Main.java`, oldString: 'a', newString: 'b' }),
  vscode('insert_edit_into_file', { filePath: `${P}/src/Main.java`, code: 'x' }),
  vscode('multi_replace_string_in_file', { replacements: [{ filePath: `${P}/ai-sandbox/a.md` }] }),
  vscode('multi_replace_string_in_file', { replacements: [{ filePath: `${P}/ai-sandbox/a.md` }, { filePath: `${P}/src/A.java` }] }),
  vscode('multi_replace_string_in_file', { replacements: [] }),
  vscode('apply_patch', { input: patch('*** Add File: ai-sandbox/demo.md', '+x'), explanation: 'x' }),
  vscode('mcp_frc-mentor_notes_read', {}),
  vscode('mcp_frc-mentor_fr_file_feedback', {}),
  vscode('mcp_github_create_or_update_file', {}),
  vscode('mcp_frc-mentor_write_file', {}),
]

const isDeny = decision => decision.permissionDecision === 'deny'

test('PowerShell guard makes the same decision as the Node guard', { skip }, async () => {
  const env = { ...process.env }
  delete env.PLUGIN_ROOT
  delete env.COPILOT_PROJECT_DIR
  const results = await Promise.all(CASES.map(input =>
    runPowerShell(GUARD_COMMAND, JSON.stringify(input), { cwd: PLUGIN_ROOT, env })))
  CASES.forEach((input, i) => {
    const { status, stdout, stderr } = results[i]
    assert.equal(status, 0, `case ${i}: ${stderr}`)
    const ps = JSON.parse(stdout)
    const node = decide(input, input.cwd ?? PLUGIN_ROOT)
    assert.equal(isDeny(ps), isDeny(node), `case ${i} (${JSON.stringify(input).slice(0, 120)}): PowerShell ${stdout}`)
    if (isDeny(ps)) {
      assert.deepEqual(ps, node, `case ${i}: deny output differs`)
    } else {
      assert.deepEqual(ps, {})
    }
  })
})

test('PowerShell guard: unreadable input fails closed', { skip }, async () => {
  for (const stdin of ['not json', '', 'null', '[1,2]']) {
    const { status, stdout } = await runPowerShell(GUARD_COMMAND, stdin, { cwd: PLUGIN_ROOT, env: process.env })
    assert.equal(status, 0)
    assert.equal(JSON.parse(stdout).permissionDecision, 'deny', `input ${JSON.stringify(stdin)}`)
  }
})

test('PowerShell guard: found through PLUGIN_ROOT when run from the workspace folder (VS Code)', { skip }, async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'frc-ws-'))
  const env = { ...process.env, PLUGIN_ROOT }
  const run = input => runPowerShell(GUARD_COMMAND, JSON.stringify(input), { cwd: workspace, env })
  const allowed = await run(vscode('create_file', { filePath: join(workspace, 'ai-sandbox', 'a.md') }))
  assert.equal(allowed.status, 0, allowed.stderr)
  assert.deepEqual(JSON.parse(allowed.stdout), {})
  const denied = await run(vscode('create_file', { filePath: join(workspace, 'src', 'A.java') }))
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny')
})

test("PowerShell guard: blocks with exit 2 when it can't find its script", { skip }, async () => {
  // VS Code runs any tool whose hook exits with something other than 0 or 2.
  const workspace = mkdtempSync(join(tmpdir(), 'frc-ws-'))
  const env = { ...process.env }
  delete env.PLUGIN_ROOT
  delete env.COPILOT_PLUGIN_ROOT
  delete env.CLAUDE_PLUGIN_ROOT
  const { status, stdout } = await runPowerShell(GUARD_COMMAND, JSON.stringify(cli('view', {})), { cwd: workspace, env })
  assert.equal(status, 2)
  assert.equal(stdout, '')
})

test('PowerShell guard: found through COPILOT_PLUGIN_ROOT when PLUGIN_ROOT is unset', { skip }, async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'frc-ws-'))
  const env = { ...process.env, COPILOT_PLUGIN_ROOT: PLUGIN_ROOT }
  delete env.PLUGIN_ROOT
  const { status, stdout, stderr } = await runPowerShell(GUARD_COMMAND, JSON.stringify(cli('bash', { command: 'ls' })), { cwd: workspace, env })
  assert.equal(status, 0, stderr)
  assert.equal(JSON.parse(stdout).permissionDecision, 'deny')
})

test('prompt hook prints the always-on rule as VS Code context', { skip }, async () => {
  const { status, stdout, stderr } = await runPowerShell(RULE_COMMAND, '{"prompt":"hi"}', { cwd: PLUGIN_ROOT, env: process.env })
  assert.equal(status, 0, stderr)
  const output = JSON.parse(stdout).hookSpecificOutput
  assert.equal(output.hookEventName, 'UserPromptSubmit')
  assert.match(output.additionalContext, /Never write code they could paste into it/)
})
