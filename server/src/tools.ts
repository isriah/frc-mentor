import type Anthropic from '@anthropic-ai/sdk'
import { SANDBOX_EXTENSIONS, sandboxTypesText } from '../../plugins/frc-mentor/hooks/shared'
import { formatPlan, type Plan } from './plans'
import { SKILLS, findSkill } from './prompt'

type ToolUnion = Anthropic.Beta.Messages.BetaToolUnion
type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam

// Tools the VS Code extension runs on the student's computer. Everything is read-only except
// write_sandbox_file, which can only write teaching files into ai-sandbox/.
export const CLIENT_TOOLS = new Set(['read_file', 'find_files', 'search_code', 'get_diagnostics', 'write_sandbox_file'])

// Tools the server runs itself.
export const SERVER_TOOLS = new Set(['load_skill', 'load_plan', 'update_notes', 'file_feedback'])

// A plain file name (no folders) with one of the teaching-file types the plugin and extension share.
export const SANDBOX_FILE_NAME = new RegExp(`^[A-Za-z0-9][\\w.-]{0,79}\\.(${SANDBOX_EXTENSIONS.join('|')})$`, 'i')
const MAX_SANDBOX_BYTES = 500_000
const MAX_NOTES_CHARS = 6_000

const skillNames = SKILLS.map(skill => skill.name)

// The order never changes, so the tool list stays in the cached prompt prefix.
const CUSTOM_TOOLS: ToolUnion[] = [
  {
    name: 'read_file',
    description:
      "Read a text file in the student's robot project. Returns numbered lines. Files longer than 2000 lines are cut off; pass start_line and end_line to read further.",
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path relative to the project root, like src/main/java/frc/robot/RobotContainer.java' },
        start_line: { type: 'integer', minimum: 1, description: 'First line to read (default 1)' },
        end_line: { type: 'integer', minimum: 1, description: 'Last line to read' },
      },
      required: ['path'],
    },
  },
  {
    name: 'find_files',
    description:
      "Find files in the student's project by glob pattern, like **/*Subsystem.java or src/main/deploy/**. Build output, .git and ai-sandbox are skipped. Returns up to 200 paths.",
    input_schema: {
      type: 'object',
      properties: { pattern: { type: 'string', description: 'Glob pattern relative to the project root' } },
      required: ['pattern'],
    },
  },
  {
    name: 'search_code',
    description:
      "Search the student's project for a regular expression. Returns matching lines as path:line: text, up to 200 matches.",
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'JavaScript regular expression' },
        include: {
          type: 'string',
          description: 'Glob for the files to search (default **/*.{java,kt,gradle,json,md,txt,yaml,yml})',
        },
        case_sensitive: { type: 'boolean', description: 'Default false' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'get_diagnostics',
    description:
      "Compile errors and warnings VS Code currently shows for the student's project (the Problems panel), optionally for one file.",
    input_schema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Limit to this file (relative path)' } },
    },
  },
  {
    name: 'write_sandbox_file',
    description:
      'Write one teaching file (a diagram, an interactive page, or an explainer) into the ai-sandbox/ folder at the top of the project. Only after the student said yes. Never robot code.',
    input_schema: {
      type: 'object',
      properties: {
        file_name: { type: 'string', description: `File name only, ending in one of: ${sandboxTypesText()}` },
        content: { type: 'string', description: 'The full file contents' },
      },
      required: ['file_name', 'content'],
    },
  },
  {
    name: 'load_skill',
    description:
      'Load one of your skills or reference documents by name. Load a workflow skill before following it, and a reference before relying on it.',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string', enum: skillNames } },
      required: ['name'],
    },
  },
  {
    name: 'load_plan',
    description:
      "Read one of the team's work plans in full, by its number from the <project_plans> list. Load it before helping with one of its tasks or answering questions about it.",
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer', minimum: 1, description: 'The plan number' } },
      required: ['id'],
    },
  },
  {
    name: 'update_notes',
    description:
      'Replace your notes about this student with a new version. Pass the complete document; it replaces the old one. Follow the notes rules: coding growth only, no personal details.',
    input_schema: {
      type: 'object',
      properties: { notes: { type: 'string', description: `The complete notes, in Markdown, under ${MAX_NOTES_CHARS} characters` } },
      required: ['notes'],
    },
  },
  {
    name: 'file_feedback',
    description:
      "Send a mentor-feedback report to the team's mentors. Only after showing the student the full report and getting a yes. No names or personal details.",
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short summary of what was wrong' },
        body: { type: 'string', description: 'The full report, in Markdown' },
      },
      required: ['title', 'body'],
    },
  },
]

// Each search in a turn re-reads the whole conversation, so searches are the costliest tool.
const MAX_SEARCHES = 2
const MAX_FETCHES = 5

/**
 * The tools for a model. The newer web tools filter results by running code, which Haiku may
 * not support, so Haiku gets the basic versions.
 */
export function toolsFor(model: string): ToolUnion[] {
  const web: ToolUnion[] = model.startsWith('claude-haiku')
    ? [
        { type: 'web_search_20250305', name: 'web_search', max_uses: MAX_SEARCHES },
        { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: MAX_FETCHES },
      ]
    : [
        { type: 'web_search_20260209', name: 'web_search', max_uses: MAX_SEARCHES },
        { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: MAX_FETCHES },
      ]
  return [...CUSTOM_TOOLS, ...web]
}

export interface ClientToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

function errorResult(id: string, message: string): ToolResult {
  return { type: 'tool_result', tool_use_id: id, is_error: true, content: message }
}

function inputOf(block: ToolUseBlock): Record<string, unknown> {
  return block.input !== null && typeof block.input === 'object' ? (block.input as Record<string, unknown>) : {}
}

/**
 * Checks a client tool call before it goes to the extension. The extension checks again, but the
 * server is the one place a modified extension can't skip. Returns an error message, or undefined.
 */
export function checkClientToolInput(name: string, input: Record<string, unknown>): string | undefined {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : undefined)
  switch (name) {
    case 'read_file':
      return text('path') ? undefined : 'read_file needs a path.'
    case 'find_files':
      return text('pattern') ? undefined : 'find_files needs a pattern.'
    case 'search_code': {
      const pattern = text('pattern')
      if (!pattern) {
        return 'search_code needs a pattern.'
      }
      try {
        new RegExp(pattern)
        return undefined
      } catch {
        return `"${pattern}" isn't a valid regular expression.`
      }
    }
    case 'get_diagnostics':
      return undefined
    case 'write_sandbox_file': {
      const fileName = text('file_name') ?? ''
      if (!SANDBOX_FILE_NAME.test(fileName)) {
        return `Teaching files need a plain file name (no folders) ending in one of: ${sandboxTypesText()}.`
      }
      const content = text('content')
      if (content === undefined) {
        return 'write_sandbox_file needs content.'
      }
      if (new TextEncoder().encode(content).length > MAX_SANDBOX_BYTES) {
        return 'That file is too large for the sandbox (500 KB limit).'
      }
      return undefined
    }
    default:
      return `Unknown tool: ${name}`
  }
}

export interface ServerToolDeps {
  saveNotes(notes: string): Promise<void>
  fileFeedback(title: string, body: string): Promise<number>
  activePlans(): Promise<Plan[]>
}

/** Runs a server-side tool and returns its result block. */
export async function runServerTool(block: ToolUseBlock, deps: ServerToolDeps): Promise<ToolResult> {
  const input = inputOf(block)
  switch (block.name) {
    case 'load_skill': {
      const skill = typeof input.name === 'string' ? findSkill(input.name) : undefined
      if (!skill) {
        return errorResult(block.id, `No skill by that name. Available: ${skillNames.join(', ')}`)
      }
      // Skills loaded by the model take no arguments, so $ARGUMENTS means "see the student's message".
      const body = skill.body.replaceAll('$ARGUMENTS', "(see the student's message)")
      return { type: 'tool_result', tool_use_id: block.id, content: body }
    }
    case 'load_plan': {
      const plans = await deps.activePlans()
      const plan = plans.find(candidate => candidate.id === input.id)
      if (!plan) {
        const available = plans.map(candidate => `${candidate.id} (${candidate.title})`).join(', ')
        return errorResult(block.id, available ? `No active plan with that number. Active plans: ${available}` : 'The team has no active plans right now.')
      }
      return { type: 'tool_result', tool_use_id: block.id, content: formatPlan(plan) }
    }
    case 'update_notes': {
      const notes = typeof input.notes === 'string' ? input.notes.trim() : ''
      if (notes.length > MAX_NOTES_CHARS) {
        return errorResult(block.id, `Notes must be under ${MAX_NOTES_CHARS} characters. Merge or summarize older topics and try again.`)
      }
      await deps.saveNotes(notes)
      return { type: 'tool_result', tool_use_id: block.id, content: 'Notes saved.' }
    }
    case 'file_feedback': {
      const title = typeof input.title === 'string' ? input.title.trim() : ''
      const body = typeof input.body === 'string' ? input.body.trim() : ''
      if (title === '' || body === '') {
        return errorResult(block.id, 'Not sent: the report needs both a title and a body.')
      }
      const id = await deps.fileFeedback(title.slice(0, 200), body.slice(0, 20_000))
      return {
        type: 'tool_result',
        tool_use_id: block.id,
        content: `Sent to the mentors' review queue (report #${id}). There's no link; the mentors see it in their dashboard.`,
      }
    }
    default:
      return errorResult(block.id, `Unknown tool: ${block.name}`)
  }
}

export interface ToolPlan {
  serverCalls: ToolUseBlock[]
  clientCalls: ClientToolCall[]
  // Client calls the server rejected; their error results go back to the model directly.
  rejected: ToolResult[]
}

/** Splits a response's tool calls into the ones the server runs and the ones for the extension. */
export function planToolCalls(content: readonly Anthropic.Beta.Messages.BetaContentBlock[]): ToolPlan {
  const plan: ToolPlan = { serverCalls: [], clientCalls: [], rejected: [] }
  for (const block of content) {
    if (block.type !== 'tool_use') {
      continue
    }
    if (SERVER_TOOLS.has(block.name)) {
      plan.serverCalls.push(block)
      continue
    }
    const input = inputOf(block)
    const problem = CLIENT_TOOLS.has(block.name) ? checkClientToolInput(block.name, input) : `Unknown tool: ${block.name}`
    if (problem) {
      plan.rejected.push(errorResult(block.id, problem))
    } else {
      plan.clientCalls.push({ id: block.id, name: block.name, input })
    }
  }
  return plan
}
