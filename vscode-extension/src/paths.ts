import * as path from 'node:path'
import { SANDBOX_EXTENSIONS, SANDBOX_FOLDER, sandboxTypesText } from '../../plugins/frc-mentor/hooks/shared'

// Pure helpers for the tools, kept free of the vscode module so they can be unit tested.

export { SANDBOX_FOLDER, sandboxTypesText }
// The folder and file types are shared with the plugin and the server. Here a teaching file is a
// plain file name (no folders) with one of those types; the extension writes the .gitignore itself.
export const SANDBOX_FILE_NAME = new RegExp(`^[A-Za-z0-9][\\w.-]{0,79}\\.(${SANDBOX_EXTENSIONS.join('|')})$`, 'i')

// Folders no tool looks in: build output, version control, editor settings, and the sandbox.
export const EXCLUDE_GLOB = '**/{.git,.gradle,build,bin,out,node_modules,.vscode,.idea,.wpilib,ai-sandbox}/**'
export const DEFAULT_SEARCH_GLOB = '**/*.{java,kt,gradle,json,md,txt,yaml,yml}'

// Files that might hold secrets. The mentor never reads them.
const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|ed25519|ecdsa)(\.pub)?|\.netrc|\.npmrc|credentials(\.json)?)$/i

export const MAX_READ_LINES = 2_000
export const MAX_READ_BYTES = 1_000_000
export const MAX_RESULTS = 200

/** Resolves a model-supplied path inside the project root. Returns undefined if it escapes the root. */
export function resolveInside(root: string, relative: string): string | undefined {
  const cleaned = relative.trim().replace(/^\.\/+/, '')
  if (cleaned === '' || path.isAbsolute(cleaned) || /^[A-Za-z]:/.test(cleaned)) {
    return cleaned === '' ? root : undefined
  }
  const target = path.resolve(root, cleaned)
  const rel = path.relative(root, target)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return undefined
  }
  return target
}

/** The project-relative path with forward slashes, as the mentor sees it. */
export function toProjectPath(root: string, absolute: string): string {
  return path.relative(root, absolute).split(path.sep).join('/')
}

export function isSecretPath(projectPath: string): boolean {
  return SECRET_FILE.test(projectPath.replace(/\\/g, '/'))
}

export function isInsideGit(projectPath: string): boolean {
  return /(^|\/)\.git(\/|$)/.test(projectPath.replace(/\\/g, '/'))
}

/** Numbers lines like `cat -n`, for the requested range, cut at MAX_READ_LINES. */
export function numberLines(text: string, startLine = 1, endLine?: number): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  const start = Math.max(1, Math.floor(startLine))
  const requestedEnd = endLine ? Math.min(Math.floor(endLine), lines.length) : lines.length
  const end = Math.min(requestedEnd, start + MAX_READ_LINES - 1)
  if (start > lines.length) {
    return `(The file has ${lines.length} lines.)`
  }
  const width = String(end).length
  const body = lines
    .slice(start - 1, end)
    .map((line, index) => `${String(start + index).padStart(width)}\t${line}`)
    .join('\n')
  const more = end < lines.length ? `\n\n(Showing lines ${start}-${end} of ${lines.length}. Pass start_line to read more.)` : ''
  return body + more
}

export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

/** The status line the panel shows while a tool runs. */
export function describeToolCall(call: ToolCall): string {
  const input = call.input
  const quote = (value: unknown) => (typeof value === 'string' ? value : '')
  switch (call.name) {
    case 'read_file':
      return `Reading ${quote(input.path)}`
    case 'find_files':
      return `Looking for ${quote(input.pattern)}`
    case 'search_code':
      return `Searching the code for ${quote(input.pattern)}`
    case 'get_diagnostics':
      return input.path ? `Checking problems in ${quote(input.path)}` : 'Checking the Problems panel'
    case 'write_sandbox_file':
      return `Saving ${SANDBOX_FOLDER}/${quote(input.file_name)}`
    default:
      return `Running ${call.name}`
  }
}

/** Recognizes `path/to/File.java:42` and `File.java:10-20` references in the mentor's replies. */
export const FILE_REFERENCE = /^((?:[\w.-]+\/)*[\w.-]+\.(?:java|kt|gradle|json|md|html|svg|txt|csv|yaml|yml|xml|properties))(?::(\d+)(?:-\d+)?)?$/
