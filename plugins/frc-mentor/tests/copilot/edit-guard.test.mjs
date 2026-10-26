// Unit tests for the Copilot edit guard. Run with: node --test plugins/frc-mentor/tests/copilot/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { copyFileSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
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

// VS Code Copilot Chat sends {tool_name, tool_input} with no cwd, and reads hookSpecificOutput.
const vscode = (tool_name, tool_input) => decide({ tool_name, tool_input, hook_event_name: 'PreToolUse' }, ROOT)

test('VS Code: a deny is also given in hookSpecificOutput', () => {
  const decision = vscode('run_in_terminal', { command: 'ls' })
  assertDenied(decision)
  assert.equal(decision.hookSpecificOutput.hookEventName, 'PreToolUse')
  assert.equal(decision.hookSpecificOutput.permissionDecision, 'deny')
  assert.match(decision.hookSpecificOutput.permissionDecisionReason, /Mentor mode can't change robot code/)
})

test('VS Code: read-only tools pass', () => {
  for (const tool of ['read_file', 'list_dir', 'file_search', 'grep_search', 'semantic_search', 'get_errors', 'fetch_webpage', 'skill', 'copilot_readFile']) {
    assertAllowed(vscode(tool, { filePath: `${ROOT}/src/A.java` }))
  }
})

test('VS Code: editing a project file is denied', () => {
  assertDenied(vscode('replace_string_in_file', { filePath: `${ROOT}/src/Main.java`, oldString: 'a', newString: 'b' }))
  assertDenied(vscode('create_file', { filePath: `${ROOT}/src/New.java`, content: 'x' }))
  assertDenied(vscode('insert_edit_into_file', { filePath: `${ROOT}/src/Main.java`, code: 'x' }))
  assertDenied(vscode('copilot_replaceString', { filePath: `${ROOT}/src/Main.java` }))
  assertDenied(vscode('edit_notebook_file', { filePath: `${ROOT}/a.ipynb` }))
  assertDenied(vscode('create_directory', { dirPath: `${ROOT}/src/x` }))
})

test('VS Code: sandbox teaching files pass', () => {
  assertAllowed(vscode('create_file', { filePath: `${ROOT}/ai-sandbox/pid.md`, content: 'x' }))
  assertAllowed(vscode('replace_string_in_file', { filePath: `${ROOT}/ai-sandbox/pid.html` }))
  assertDenied(vscode('create_file', { filePath: `${ROOT}/ai-sandbox/Intake.java` }))
})

test('VS Code: multi-file replace passes only when every file is in the sandbox', () => {
  const sandbox = { filePath: `${ROOT}/ai-sandbox/a.md` }
  const project = { filePath: `${ROOT}/src/Main.java` }
  assertAllowed(vscode('multi_replace_string_in_file', { replacements: [sandbox] }))
  assertDenied(vscode('multi_replace_string_in_file', { replacements: [sandbox, project] }))
  assertDenied(vscode('multi_replace_string_in_file', { replacements: [] }))
  assertDenied(vscode('multi_replace_string_in_file', {}))
})

test('VS Code: apply_patch is checked like the CLI one', () => {
  assertAllowed(vscode('apply_patch', { input: patch('*** Add File: ai-sandbox/demo.md', '+x'), explanation: 'x' }))
  assertDenied(vscode('apply_patch', { input: patch('*** Update File: src/Main.java', '@@', '-a', '+b') }))
})

test("VS Code: the plugin's own MCP tools pass, others are denied", () => {
  for (const tool of ['mcp_frc-mentor_notes_read', 'mcp_frc-mentor_notes_write', 'mcp_frc-mentor2_notes_forget', 'mcp_frc-mentor_fr_file_feedback']) {
    assertAllowed(vscode(tool, {}))
  }
  for (const tool of ['mcp_github_create_or_update_file', 'mcp_evil_notes_write', 'mcp_frc-mentor_write_file']) {
    assertDenied(vscode(tool, {}))
  }
})

test('run as a script: VS Code input, project root from the working folder', () => {
  const run = (input) => {
    const result = spawnSync(process.execPath, [GUARD], { input: JSON.stringify(input), encoding: 'utf8', cwd: process.cwd() })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const inside = `${process.cwd()}/ai-sandbox/a.md`
  assertAllowed(run({ tool_name: 'create_file', tool_input: { filePath: inside, content: 'x' } }))
  assertDenied(run({ tool_name: 'create_file', tool_input: { filePath: `${process.cwd()}/src/A.java` } }))
})

test('run as a script through a symlinked folder: still decides (a silent guard would allow)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-link-'))
  try {
    // Link to a temporary copy, never to the real copilot/ folder: on Windows, a recursive
    // delete can follow a junction and empty the folder it points to.
    const real = join(dir, 'real')
    mkdirSync(real)
    copyFileSync(GUARD, join(real, 'edit-guard.mjs'))
    const link = join(dir, 'plugin')
    // 'junction' lets Windows make the link without admin rights; other systems ignore it.
    symlinkSync(real, link, 'junction')
    const result = spawnSync(process.execPath, [join(link, 'edit-guard.mjs')], {
      input: JSON.stringify({ toolName: 'bash', toolArgs: { command: 'ls' }, cwd: ROOT }),
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assertDenied(JSON.parse(result.stdout))
  } finally {
    // Remove the link itself first, so the recursive delete never walks through it.
    // unlink removes a symlink; Windows junctions need rmdir (which removes only the link).
    const link = join(dir, 'plugin')
    try {
      unlinkSync(link)
    } catch {
      try {
        rmdirSync(link)
      } catch {}
    }
    rmSync(dir, { recursive: true, force: true })
  }
})
