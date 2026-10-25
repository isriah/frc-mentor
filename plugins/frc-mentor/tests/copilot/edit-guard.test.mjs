// Unit tests for the Copilot edit guard. Run with: node --test plugins/frc-mentor/tests/copilot/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decide } from '../../copilot/edit-guard.mjs'

const GUARD = fileURLToPath(new URL('../../copilot/edit-guard.mjs', import.meta.url))
const ROOT = '/home/student/robot'
const WIN_ROOT = 'C:\\robot'

const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch', ''].join('\n')
const call = (toolName, toolArgs, cwd = ROOT) => decide({ toolName, toolArgs, cwd }, cwd)

function assertAllowed(decision) {
  assert.deepEqual(decision, {})
}

function assertDenied(decision) {
  assert.equal(decision.permissionDecision, 'deny')
  assert.match(decision.permissionDecisionReason, /Mentor mode can't change robot code/)
}

test('read-only tools pass', () => {
  for (const tool of ['view', 'rg', 'grep', 'glob', 'skill', 'web_fetch', 'web_search', 'report_intent', 'ask_user']) {
    assertAllowed(call(tool, { path: 'src/A.java' }))
  }
})

test('shell commands are denied', () => {
  assertDenied(call('bash', { command: 'ls' }))
  assertDenied(call('powershell', { command: 'dir' }))
})

test('patch adding a sandbox .md passes', () => {
  assertAllowed(call('apply_patch', patch('*** Add File: ai-sandbox/demo.md', '+# hi')))
})

test('patch adding a sandbox .html by absolute path passes', () => {
  assertAllowed(call('apply_patch', patch(`*** Add File: ${ROOT}/ai-sandbox/pid.html`, '+x')))
})

test('patch touching a sandbox file and a robot file is denied', () => {
  const both = patch(
    '*** Add File: ai-sandbox/demo.md',
    '+# hi',
    '*** Update File: src/main/java/frc/robot/Constants.java',
    '@@',
    '-a',
    '+b',
  )
  assertDenied(call('apply_patch', both))
})

test('robot code inside the sandbox is denied', () => {
  assertDenied(call('apply_patch', patch('*** Add File: ai-sandbox/Intake.java', '+x')))
})

test('a ../ step out of the sandbox is denied', () => {
  assertDenied(call('apply_patch', patch('*** Add File: ai-sandbox/../src/x.md', '+x')))
})

test('a sandbox folder that is not at the project root is denied', () => {
  assertDenied(call('apply_patch', patch('*** Add File: src/ai-sandbox/x.md', '+x')))
  assertDenied(call('create', { path: `${ROOT}/src/ai-sandbox/x.md` }))
  assertDenied(call('create', { path: '/elsewhere/ai-sandbox/x.md' }))
})

test('moving a file out of the sandbox is denied', () => {
  assertDenied(call('apply_patch', patch('*** Update File: ai-sandbox/a.md', '*** Move to: src/a.md')))
})

test('creating the sandbox .gitignore passes', () => {
  assertAllowed(call('create', { path: `${ROOT}/ai-sandbox/.gitignore`, file_text: '*' }))
})

test('editing a robot file is denied', () => {
  assertDenied(call('edit', { path: `${ROOT}/src/Robot.java` }))
  assertDenied(call('create', { path: `${ROOT}/src/New.java` }))
})

test('edit tool inside the sandbox passes', () => {
  assertAllowed(call('edit', { path: `${ROOT}/ai-sandbox/notes.txt` }))
})

test('a Windows sandbox path passes', () => {
  assertAllowed(call('create', { path: 'C:\\robot\\ai-sandbox\\a.svg' }, WIN_ROOT))
})

test('a GitHub MCP write tool is denied', () => {
  assertDenied(call('github-mcp-server-push_files', {}))
})

test("the plugin's own MCP tools pass", () => {
  for (const tool of ['frc-mentor-notes_read', 'frc-mentor-notes_write', 'frc-mentor-notes_forget', 'frc-mentor-file_feedback', 'frc-mentor/notes_read', 'plugin_frc-mentor_frc-mentor-notes_write']) {
    assertAllowed(call(tool, { topic: 'pid' }))
  }
})

test('look-alike MCP tool names are denied', () => {
  for (const tool of ['frc-mentor-notes_delete_repo', 'evil-frc-mentor-notes_read-x', 'notfrc-mentor-notes_read', 'frc-mentor-write_file', 'notes_write', 'frc-mentor-notes_read.sh']) {
    assertDenied(call(tool, {}))
  }
})

test('a tool call with no name is denied', () => {
  assertDenied(decide({}, ROOT))
  assertDenied(decide(null, ROOT))
})

test('Windows paths in a patch: relative and absolute pass', () => {
  assertAllowed(call('apply_patch', patch('*** Add File: ai-sandbox\\x.md', '+x'), WIN_ROOT))
  assertAllowed(call('apply_patch', patch('*** Add File: C:\\robot\\ai-sandbox\\x.md', '+x'), WIN_ROOT))
})

test('Windows robot file in a patch is denied', () => {
  assertDenied(call('apply_patch', patch('*** Update File: C:\\robot\\src\\main\\java\\frc\\robot\\Robot.java'), WIN_ROOT))
})

test('an empty patch is denied', () => {
  assertDenied(call('apply_patch', ''))
  assertDenied(call('apply_patch', patch()))
})

test('deleting a sandbox file passes, deleting a robot file is denied', () => {
  assertAllowed(call('apply_patch', patch('*** Delete File: ai-sandbox/old.md')))
  assertDenied(call('apply_patch', patch('*** Delete File: src/main/java/frc/robot/Constants.java')))
})

test('the sandbox folder name is matched without regard to case, like register.tsx', () => {
  assertAllowed(call('apply_patch', patch('*** Add File: AI-Sandbox/demo.md', '+x')))
  assertAllowed(call('create', { path: `${ROOT}/AI-SANDBOX/demo.MD` }))
})

test('apply_patch with an object holding the patch is checked the same way', () => {
  assertAllowed(call('apply_patch', { input: patch('*** Add File: ai-sandbox/demo.md', '+x') }))
  assertDenied(call('apply_patch', { input: patch('*** Add File: src/x.md', '+x') }))
})

function runGuard(stdin) {
  const result = spawnSync(process.execPath, [GUARD], { input: stdin, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('run as a script: reads stdin and prints the decision', () => {
  assertAllowed(runGuard(JSON.stringify({ toolName: 'view', toolArgs: { path: 'a' }, cwd: ROOT })))
  assertDenied(runGuard(JSON.stringify({ toolName: 'bash', toolArgs: { command: 'ls' }, cwd: ROOT })))
})

test('run as a script: unreadable input fails closed', () => {
  assertDenied(runGuard('not json'))
})
