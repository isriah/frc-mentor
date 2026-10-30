import * as vscode from 'vscode'
import type { ToolResult } from './api'
import {
  DEFAULT_SEARCH_GLOB,
  EXCLUDE_GLOB,
  isInsideGit,
  isSecretPath,
  MAX_READ_BYTES,
  MAX_RESULTS,
  numberLines,
  resolveInside,
  SANDBOX_FILE_NAME,
  SANDBOX_FOLDER,
  sandboxTypesText,
  toProjectPath,
  type ToolCall,
} from './paths'

// The tools the mentor runs on the student's computer. All read-only, except saving teaching
// files into ai-sandbox/. The server checks the same rules before it asks.

const MAX_SEARCH_FILE_BYTES = 512_000
const MAX_SEARCH_FILES = 5_000
const MAX_SANDBOX_BYTES = 500_000

class ToolError extends Error {}

function root(): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!folder) {
    throw new ToolError('No folder is open in VS Code. Ask the student to open the robot project folder.')
  }
  return folder.uri
}

function projectUri(relative: unknown): { uri: vscode.Uri; projectPath: string } {
  if (typeof relative !== 'string') {
    throw new ToolError('A path is required.')
  }
  const base = root()
  const absolute = resolveInside(base.fsPath, relative)
  if (!absolute) {
    throw new ToolError(`${relative} is outside the project. Only files in the open project can be read.`)
  }
  const projectPath = toProjectPath(base.fsPath, absolute)
  if (isSecretPath(projectPath) || isInsideGit(projectPath)) {
    throw new ToolError(`${projectPath} may contain secrets, so the mentor doesn't read it.`)
  }
  return { uri: vscode.Uri.file(absolute), projectPath }
}

function decode(bytes: Uint8Array, projectPath: string): string {
  if (bytes.length > MAX_READ_BYTES) {
    throw new ToolError(`${projectPath} is too large to read (${Math.round(bytes.length / 1024)} KB).`)
  }
  if (bytes.subarray(0, 8_000).includes(0)) {
    throw new ToolError(`${projectPath} isn't a text file.`)
  }
  return new TextDecoder('utf-8').decode(bytes)
}

async function readFile(input: Record<string, unknown>): Promise<string> {
  const { uri, projectPath } = projectUri(input.path)
  let stat: vscode.FileStat
  try {
    stat = await vscode.workspace.fs.stat(uri)
  } catch {
    throw new ToolError(`${projectPath} doesn't exist. Use find_files to look for it.`)
  }
  if (stat.type & vscode.FileType.Directory) {
    const entries = await vscode.workspace.fs.readDirectory(uri)
    const names = entries
      .map(([name, type]) => (type & vscode.FileType.Directory ? `${name}/` : name))
      .sort()
      .slice(0, MAX_RESULTS)
    return `${projectPath || '.'} is a folder containing:\n${names.join('\n')}`
  }
  // An open editor may have unsaved changes; read what the student sees.
  const open = vscode.workspace.textDocuments.find(doc => doc.uri.fsPath === uri.fsPath)
  const text = open ? open.getText() : decode(await vscode.workspace.fs.readFile(uri), projectPath)
  const start = typeof input.start_line === 'number' ? input.start_line : 1
  const end = typeof input.end_line === 'number' ? input.end_line : undefined
  const unsaved = open?.isDirty ? '(This file has unsaved changes in the editor; this is the editor version.)\n\n' : ''
  return unsaved + numberLines(text, start, end)
}

async function findFiles(input: Record<string, unknown>): Promise<string> {
  const base = root()
  const pattern = typeof input.pattern === 'string' ? input.pattern.replace(/^\.?\/+/, '') : ''
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(base, pattern), EXCLUDE_GLOB, MAX_RESULTS + 1)
  const paths = found.map(uri => toProjectPath(base.fsPath, uri.fsPath)).filter(p => !isSecretPath(p)).sort()
  if (paths.length === 0) {
    return `No files match ${pattern}.`
  }
  const more = paths.length > MAX_RESULTS ? `\n(More than ${MAX_RESULTS} files match; narrow the pattern.)` : ''
  return paths.slice(0, MAX_RESULTS).join('\n') + more
}

async function searchCode(input: Record<string, unknown>): Promise<string> {
  const base = root()
  const pattern = typeof input.pattern === 'string' ? input.pattern : ''
  let regex: RegExp
  try {
    regex = new RegExp(pattern, input.case_sensitive === true ? '' : 'i')
  } catch {
    throw new ToolError(`"${pattern}" isn't a valid regular expression.`)
  }
  const include = typeof input.include === 'string' && input.include.trim() ? input.include.trim() : DEFAULT_SEARCH_GLOB
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(base, include), EXCLUDE_GLOB, MAX_SEARCH_FILES)
  files.sort((a, b) => a.fsPath.localeCompare(b.fsPath))
  const matches: string[] = []
  for (const uri of files) {
    const projectPath = toProjectPath(base.fsPath, uri.fsPath)
    if (isSecretPath(projectPath)) {
      continue
    }
    let bytes: Uint8Array
    try {
      bytes = await vscode.workspace.fs.readFile(uri)
    } catch {
      continue
    }
    if (bytes.length > MAX_SEARCH_FILE_BYTES || bytes.subarray(0, 8_000).includes(0)) {
      continue
    }
    const lines = new TextDecoder('utf-8').decode(bytes).split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i]!)) {
        matches.push(`${projectPath}:${i + 1}: ${lines[i]!.trim().slice(0, 200)}`)
        if (matches.length > MAX_RESULTS) {
          return `${matches.slice(0, MAX_RESULTS).join('\n')}\n(More than ${MAX_RESULTS} matches; narrow the search.)`
        }
      }
    }
  }
  return matches.length ? matches.join('\n') : `No matches for ${pattern} in ${include}.`
}

function getDiagnostics(input: Record<string, unknown>): string {
  const base = root()
  const only = input.path ? projectUri(input.path).uri.fsPath : undefined
  const severity = ['error', 'warning', 'info', 'hint']
  const lines: string[] = []
  for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
    if (only ? uri.fsPath !== only : !resolveInside(base.fsPath, toProjectPath(base.fsPath, uri.fsPath))) {
      continue
    }
    const projectPath = toProjectPath(base.fsPath, uri.fsPath)
    for (const d of diagnostics) {
      if (d.severity > vscode.DiagnosticSeverity.Warning) {
        continue
      }
      lines.push(`${projectPath}:${d.range.start.line + 1}:${d.range.start.character + 1} ${severity[d.severity]}: ${d.message}`)
    }
  }
  if (lines.length === 0) {
    return only
      ? 'No errors or warnings in that file. (Java errors appear only after the Java extension has loaded the project.)'
      : 'No errors or warnings in the Problems panel. (Java errors appear only after the Java extension has loaded the project.)'
  }
  const more = lines.length > MAX_RESULTS ? `\n(${lines.length - MAX_RESULTS} more not shown.)` : ''
  return lines.slice(0, MAX_RESULTS).join('\n') + more
}

async function writeSandboxFile(input: Record<string, unknown>): Promise<string> {
  const base = root()
  const fileName = typeof input.file_name === 'string' ? input.file_name : ''
  const content = typeof input.content === 'string' ? input.content : ''
  if (!SANDBOX_FILE_NAME.test(fileName)) {
    throw new ToolError(`Teaching files need a plain file name ending in one of: ${sandboxTypesText()}.`)
  }
  const bytes = new TextEncoder().encode(content)
  if (bytes.length > MAX_SANDBOX_BYTES) {
    throw new ToolError('That file is too large for the sandbox (500 KB limit).')
  }
  const folder = vscode.Uri.joinPath(base, SANDBOX_FOLDER)
  await vscode.workspace.fs.createDirectory(folder)
  const ignore = vscode.Uri.joinPath(folder, '.gitignore')
  try {
    await vscode.workspace.fs.stat(ignore)
  } catch {
    // Keeps the whole sandbox out of the team's repository.
    await vscode.workspace.fs.writeFile(ignore, new TextEncoder().encode('*\n'))
  }
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, fileName), bytes)
  return `Saved ${SANDBOX_FOLDER}/${fileName}. The student can click the file name in the chat to open it.`
}

export async function runTool(call: ToolCall): Promise<ToolResult> {
  try {
    let content: string
    switch (call.name) {
      case 'read_file':
        content = await readFile(call.input)
        break
      case 'find_files':
        content = await findFiles(call.input)
        break
      case 'search_code':
        content = await searchCode(call.input)
        break
      case 'get_diagnostics':
        content = getDiagnostics(call.input)
        break
      case 'write_sandbox_file':
        content = await writeSandboxFile(call.input)
        break
      default:
        throw new ToolError(`This version of the extension doesn't have a ${call.name} tool.`)
    }
    return { id: call.id, content }
  } catch (error) {
    const message = error instanceof ToolError ? error.message : `The tool failed: ${(error as Error).message}`
    return { id: call.id, content: message, isError: true }
  }
}
