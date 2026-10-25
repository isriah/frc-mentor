// Copilot preToolUse hook: the Copilot version of the edit guard in hooks/register.tsx.
// Copilot runs this before every tool call, in every agent, while the plugin is enabled.
// It reads {toolName, toolArgs, cwd} on stdin and prints a decision on stdout.
// Read-only tools and the plugin's own MCP tools pass. File writes pass only for teaching
// files in ai-sandbox/. Everything else (shell, unknown tools, other MCP tools) is denied.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SANDBOX_FOLDER = 'ai-sandbox'
const SANDBOX_FILE = /(\.(html?|svg|md|txt|csv)|^\.gitignore)$/i
const DENIED =
  "Mentor mode can't change robot code or project files, or run commands. Describe the change so the student can make it. " +
  `Teaching materials (.html, .svg, .md, .txt, .csv) can go in the ${SANDBOX_FOLDER}/ folder when asked. ` +
  'A mentor can turn the FRC Mentor plugin off for themselves.'

// Tools that only read, search, or talk. Anything not listed here or below is denied.
const READ_ONLY_TOOLS = new Set([
  'view', 'rg', 'grep', 'glob', 'skill', 'web_fetch', 'web_search',
  'report_intent', 'ask_user', 'fetch_copilot_cli_documentation',
])
// Tools that write one file named by a path argument (used by some models instead of apply_patch).
const PATH_WRITE_TOOLS = new Set(['create', 'edit', 'str_replace', 'str_replace_editor', 'write'])
// The plugin's own MCP tools (mcp/server.mjs). They never touch the robot project: notes go to
// ~/.frc-mentor/notes/ and feedback goes to GitHub. Copilot names MCP tools `<server>-<tool>`;
// the prefix may carry a plugin namespace, so only the end of the name is matched.
const OWN_MCP_TOOL = /(?:^|[-_/:])frc-mentor[-_/](?:file_feedback|notes_read|notes_write|notes_forget)$/

function normalize(path) {
  return path.replace(/\\/g, '/')
}

function isSandboxPath(path, projectRoot) {
  const normalized = normalize(path.trim())
  if (normalized.split('/').includes('..')) {
    return false
  }
  const root = normalize(projectRoot).replace(/\/+$/, '').toLowerCase()
  const lower = normalized.toLowerCase()
  const isInside =
    lower.startsWith(`${root}/${SANDBOX_FOLDER}/`) ||
    lower.startsWith(`${SANDBOX_FOLDER}/`) ||
    lower.startsWith(`./${SANDBOX_FOLDER}/`)
  const name = normalized.slice(normalized.lastIndexOf('/') + 1)
  return isInside && SANDBOX_FILE.test(name)
}

/** Every file an apply_patch touches: added, updated, deleted, or moved to. */
function patchPaths(patch) {
  const paths = []
  for (const line of patch.split(/\r?\n/)) {
    const match = line.match(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/) ?? line.match(/^\*\*\* Move to: (.+)$/)
    if (match) {
      paths.push(match[1])
    }
  }
  return paths
}

export function decide(input, projectRoot) {
  const tool = typeof input?.toolName === 'string' ? input.toolName : ''
  const args = input?.toolArgs
  if (READ_ONLY_TOOLS.has(tool) || OWN_MCP_TOOL.test(tool)) {
    return {}
  }
  if (tool === 'apply_patch') {
    const patch = typeof args === 'string' ? args : typeof args?.input === 'string' ? args.input : typeof args?.patch === 'string' ? args.patch : ''
    const paths = patchPaths(patch)
    const isAllowed = paths.length > 0 && paths.every(path => isSandboxPath(path, projectRoot))
    return isAllowed ? {} : deny()
  }
  if (PATH_WRITE_TOOLS.has(tool)) {
    const path = args?.path ?? args?.file_path ?? args?.filePath
    return typeof path === 'string' && isSandboxPath(path, projectRoot) ? {} : deny()
  }
  return deny()
}

function deny() {
  return { permissionDecision: 'deny', permissionDecisionReason: DENIED }
}

async function main() {
  let text = ''
  for await (const chunk of process.stdin) {
    text += chunk
  }
  let decision
  try {
    const input = JSON.parse(text)
    const root = input.cwd || process.env.COPILOT_PROJECT_DIR || process.cwd()
    decision = decide(input, root)
  } catch {
    // Can't read the request: fail closed.
    decision = deny()
  }
  process.stdout.write(JSON.stringify(decision))
}

// Run only when Copilot starts this file, not when a test imports it.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main()
}
