import { HttpError } from './http'

// Work plans mentors add on the dashboard's Projects tab. The mentor sees a short list of the active
// plans with the first message of a conversation, and reads a whole plan with the load_plan tool.

export interface Plan {
  id: number
  title: string
  workspace: string | null
  content: string
  active: number
  created_at: string
  updated_at: string
}

export interface PlanFields {
  title: string
  workspace: string | null
  content: string
  active: boolean
}

const MAX_TITLE_CHARS = 120
const MAX_WORKSPACE_CHARS = 200
// About 10,000 tokens. The plan stays in the conversation once loaded, so size costs money every turn.
export const MAX_PLAN_CHARS = 40_000
const MAX_LISTED_HEADINGS = 60
const MAX_HEADING_CHARS = 160

/** The plan's ## and ### headings, leaving out any inside code blocks. */
export function planHeadings(content: string): { level: 2 | 3; text: string }[] {
  const headings: { level: 2 | 3; text: string }[] = []
  let fence: string | null = null
  for (const line of content.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (mark) {
      const [, marks, rest] = mark as unknown as [string, string, string]
      if (fence === null) {
        fence = marks
      } else if (marks[0] === fence[0] && marks.length >= fence.length && rest.trim() === '') {
        fence = null
      }
      continue
    }
    const heading = fence === null ? /^(#{2,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line) : null
    if (heading) {
      headings.push({ level: heading[1]!.length as 2 | 3, text: heading[2]!.slice(0, MAX_HEADING_CHARS) })
    }
  }
  return headings
}

function sameProject(plan: Plan, workspace: string | null): boolean {
  return plan.workspace !== null && workspace !== null && plan.workspace.toLowerCase() === workspace.toLowerCase()
}

/**
 * The list of active plans a new conversation starts with. Plans for the open project, or for no
 * particular one, show their tasks. Others get one line, since a student's folder may be renamed.
 */
export function formatPlanList(plans: readonly Plan[], workspace: string | null): string | undefined {
  if (plans.length === 0) {
    return undefined
  }
  const lines = [`<project_plans>`, `The student has the project folder \`${workspace ?? '(unknown)'}\` open.`]
  for (const plan of plans) {
    const about = plan.workspace ? `for the project \`${plan.workspace}\`` : 'not tied to one project'
    lines.push('', `Plan ${plan.id}: ${plan.title} (${about})`)
    if (plan.workspace !== null && !sameProject(plan, workspace)) {
      continue
    }
    const headings = planHeadings(plan.content)
    for (const heading of headings.slice(0, MAX_LISTED_HEADINGS)) {
      lines.push(`${heading.level === 3 ? '  ' : ''}- ${heading.text}`)
    }
    if (headings.length > MAX_LISTED_HEADINGS) {
      lines.push(`- (${headings.length - MAX_LISTED_HEADINGS} more; load the plan to see them)`)
    }
  }
  lines.push('</project_plans>')
  return lines.join('\n')
}

/** What load_plan returns: the whole plan, as it is now. */
export function formatPlan(plan: Plan): string {
  return [
    `Plan ${plan.id}: ${plan.title}`,
    plan.workspace ? `Project: ${plan.workspace}` : 'Project: not tied to one',
    `Last changed: ${plan.updated_at.slice(0, 10)}`,
    '',
    plan.content,
  ].join('\n')
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'bad_plan', `${what} must be text.`)
  }
  return value.trim()
}

/** Checks the fields a mentor sent. Fields that weren't sent are left out of the result. */
export function parsePlanFields(body: Record<string, unknown>): Partial<PlanFields> {
  const fields: Partial<PlanFields> = {}
  if (body.title !== undefined) {
    const title = text(body.title, 'The title').replace(/\s+/g, ' ')
    if (title === '' || title.length > MAX_TITLE_CHARS) {
      throw new HttpError(400, 'bad_plan', `Give the plan a title of up to ${MAX_TITLE_CHARS} characters.`)
    }
    fields.title = title
  }
  if (body.workspace !== undefined) {
    const workspace = body.workspace === null ? '' : text(body.workspace, 'The project folder')
    if (workspace.length > MAX_WORKSPACE_CHARS || /[\\/\r\n`]/.test(workspace)) {
      throw new HttpError(400, 'bad_plan', 'Enter just the project folder\'s name, like 321-Rebuilt-2026, not its full path.')
    }
    fields.workspace = workspace || null
  }
  if (body.content !== undefined) {
    const content = text(body.content, 'The plan')
    if (content === '') {
      throw new HttpError(400, 'bad_plan', 'The plan is empty.')
    }
    if (content.length > MAX_PLAN_CHARS) {
      throw new HttpError(
        400,
        'bad_plan',
        `The plan is ${content.length.toLocaleString('en-US')} characters. The limit is ${MAX_PLAN_CHARS.toLocaleString('en-US')}, so split it into two plans.`,
      )
    }
    fields.content = content
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') {
      throw new HttpError(400, 'bad_plan', 'active must be true or false.')
    }
    fields.active = body.active
  }
  return fields
}
