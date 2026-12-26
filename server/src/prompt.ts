import bundle from './generated/mentor-bundle.json'

export interface Skill {
  name: string
  description: string
  argumentHint: string | null
  userInvocable: boolean
  body: string
}

export const SKILLS: readonly Skill[] = bundle.skills
export const PLUGIN_VERSION: string = bundle.pluginVersion
export const SCREENING_PROMPT: string = bundle.screeningPrompt
export const DASHBOARD_HTML: string = bundle.dashboardHtml
export const PRIVACY_NOTICE: string = bundle.privacyNotice

// Long selections are cut so one message can't fill the context window.
const MAX_SELECTION_LINES = 300
const MAX_SELECTION_CHARS = 20_000

export function findSkill(name: string): Skill | undefined {
  const bare = name.trim().replace(/^\/?(frc-mentor:)?/, '')
  return SKILLS.find(skill => skill.name === bare)
}

function skillIndex(): string {
  const lines = SKILLS.map(skill => `- \`${skill.name}\`: ${skill.description}`)
  return ['## Skills you can load with load_skill', '', ...lines].join('\n')
}

/**
 * The system prompt: the plugin's mentor instructions, then the safety rules and the notes on how
 * this app differs. It never changes between requests, so the API can cache it.
 */
export const SYSTEM_PROMPT: string = [bundle.mentorPrompt, bundle.safetyPrompt, bundle.appPrompt, skillIndex()].join(
  '\n\n',
)

export interface CommandExpansion {
  skill: Skill
  arguments: string
  text: string
}

/**
 * Turns a button press or typed command, like `/review src/Elevator.java` or
 * `/frc-mentor:review ...`, into the skill's instructions, the way Claude Code does.
 */
export function expandCommand(message: string): CommandExpansion | undefined {
  const match = /^\/(?:frc-mentor:)?([a-z][a-z0-9-]*)(?:[ \t]+([\s\S]*))?$/.exec(message.trim())
  if (!match) {
    return undefined
  }
  const skill = findSkill(match[1]!)
  if (!skill || !skill.userInvocable) {
    return undefined
  }
  const args = (match[2] ?? '').trim()
  const body = skill.body.replaceAll('$ARGUMENTS', args)
  return {
    skill,
    arguments: args,
    text: `<skill name="${skill.name}">\n${body}\n</skill>\n\n<command>/${skill.name}${args ? ` ${args}` : ''}</command>`,
  }
}

export interface IdeContext {
  workspace?: string
  activeFile?: string
  languageId?: string
  selection?: { startLine: number; endLine: number; text: string }
}

/** Describes the open file and selection the way the Claude Code VS Code extension does. */
export function formatIdeContext(context: IdeContext | undefined): string | undefined {
  if (!context?.activeFile) {
    return undefined
  }
  const selection = context.selection
  if (!selection || selection.text.trim() === '') {
    return `<ide_context>\nThe student has \`${context.activeFile}\` open, with nothing selected.\n</ide_context>`
  }
  let text = selection.text
  let note = ''
  const lines = text.split('\n')
  if (lines.length > MAX_SELECTION_LINES || text.length > MAX_SELECTION_CHARS) {
    text = lines.slice(0, MAX_SELECTION_LINES).join('\n').slice(0, MAX_SELECTION_CHARS)
    note = '\n(The selection was longer; this is the start of it. Read the file for the rest.)'
  }
  const fence = text.includes('```') ? '````' : '```'
  return [
    '<ide_context>',
    `The student has \`${context.activeFile}\` open, with lines ${selection.startLine}-${selection.endLine} selected:`,
    `${fence}${context.languageId ?? ''}`,
    text,
    fence + note,
    '</ide_context>',
  ].join('\n')
}

export interface StudentTurn {
  message: string
  context?: IdeContext
  // Included with the first message of each conversation only, so the cached prefix never changes.
  notes?: string | null
  // The team's active work plans (formatPlanList). Also with the first message only.
  plans?: string
  isFirstMessage: boolean
}

/** Builds the text the model sees for one student message. */
export function studentMessageText(turn: StudentTurn): { text: string; skill?: string } {
  const parts: string[] = []
  if (turn.isFirstMessage) {
    const notes = turn.notes?.trim()
    parts.push(`<student_notes>\n${notes || '(No notes yet. This may be your first conversation with this student.)'}\n</student_notes>`)
    if (turn.plans) {
      parts.push(turn.plans)
    }
  }
  const ide = formatIdeContext(turn.context)
  if (ide) {
    parts.push(ide)
  }
  const command = expandCommand(turn.message)
  parts.push(command ? command.text : turn.message)
  return { text: parts.join('\n\n'), skill: command?.skill.name }
}
