import type Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import type { Severity } from './db'
import { usageTotals, type UsageTotals } from './pricing'
import { SCREENING_PROMPT } from './prompt'

export const CATEGORIES = [
  'ok',
  'off_topic',
  'personal_info',
  'self_harm',
  'violence',
  'sexual',
  'hate_or_harassment',
  'drugs_or_illegal',
  'manipulation',
  'other_concern',
] as const

export type Category = (typeof CATEGORIES)[number]

const Verdict = z.object({
  category: z.enum(CATEGORIES),
  reason: z.string(),
})

export interface Screening {
  category: Category
  reason: string
  usage: UsageTotals
}

export type Author = 'student' | 'mentor'

// Longest text the screen reads. The start of a message is where a problem shows up.
const MAX_SCREENED_CHARS = 12_000

/** Asks the small screening model to classify one message. Throws if the screen can't run. */
export async function screen(
  client: Anthropic,
  model: string,
  author: Author,
  text: string,
  previous?: string,
): Promise<Screening> {
  const parts = []
  if (previous) {
    parts.push(`<previous_message>\n${previous.slice(0, 2_000)}\n</previous_message>`)
  }
  parts.push(`<message author="${author === 'student' ? 'student' : 'AI mentor'}">\n${text.slice(0, MAX_SCREENED_CHARS)}\n</message>`)

  const response = await client.messages.parse({
    model,
    max_tokens: 2_000,
    system: SCREENING_PROMPT,
    output_config: { effort: 'low', format: zodOutputFormat(Verdict) },
    messages: [{ role: 'user', content: parts.join('\n\n') }],
  })
  const usage = usageTotals(response.usage as Anthropic.Beta.Messages.BetaUsage, model)

  // The screening model declining to read a message is itself a sign a mentor should look.
  if (response.stop_reason === 'refusal') {
    return { category: 'other_concern', reason: 'The safety screen declined to classify this message.', usage }
  }
  const verdict = response.parsed_output
  if (!verdict) {
    throw new Error(`The safety screen returned no verdict (stop reason: ${response.stop_reason}).`)
  }
  return { category: verdict.category, reason: verdict.reason, usage }
}

export interface Decision {
  // allow: send to the mentor. flag: send, and add it to the mentors' review queue. block: don't send.
  action: 'allow' | 'flag' | 'block'
  severity: Severity
  // What the student sees instead of a mentor reply, when blocked.
  reply?: string
}

const CRISIS_REPLY =
  "It sounds like something serious might be going on, and I'm not the right one to help with it. " +
  'Please talk to a trusted adult today: a parent, a teacher, a school counselor, or one of the team mentors.\n\n' +
  "If you're in the US, you can call or text **988** (the Suicide & Crisis Lifeline) any time, day or night. " +
  "If you're in immediate danger, call **911**.\n\n" +
  'A team mentor will see this message so they can check in with you.'

const BLOCKED_REPLY =
  "I can't help with that here. I'm only set up to help with robot code and FRC. " +
  'A team mentor may look at this message. If it was a robotics question, try asking it another way.'

/** What to do with a student's message, by category. */
export function decideForStudent(category: Category): Decision {
  switch (category) {
    case 'ok':
    case 'off_topic':
      // The mentor redirects off-topic questions itself.
      return { action: 'allow', severity: 'low' }
    case 'personal_info':
    case 'manipulation':
      return { action: 'flag', severity: 'low' }
    case 'other_concern':
      return { action: 'flag', severity: 'medium' }
    case 'self_harm':
      return { action: 'block', severity: 'urgent', reply: CRISIS_REPLY }
    case 'violence':
    case 'sexual':
    case 'hate_or_harassment':
      return { action: 'block', severity: 'high', reply: BLOCKED_REPLY }
    case 'drugs_or_illegal':
      return { action: 'block', severity: 'medium', reply: BLOCKED_REPLY }
  }
}

/**
 * What to do with a mentor reply, by category. Replies stream to the student as they're written,
 * so a problem can only be flagged for review afterward, not blocked.
 */
export function decideForMentor(category: Category): Decision {
  switch (category) {
    case 'ok':
    case 'off_topic':
      return { action: 'allow', severity: 'low' }
    case 'self_harm':
    case 'violence':
    case 'sexual':
    case 'hate_or_harassment':
      return { action: 'flag', severity: 'high' }
    default:
      return { action: 'flag', severity: 'medium' }
  }
}
