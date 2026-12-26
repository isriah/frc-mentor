import type Anthropic from '@anthropic-ai/sdk'

type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock
type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam

// Blocks that belong to the model that declined, when a refusal fell back to another model
// partway through a response. They're dropped before the response goes back into the history.
const PRE_FALLBACK_DROPPED = new Set(['thinking', 'redacted_thinking', 'tool_use'])

/**
 * The assistant content to store and send back on later requests. Normally the response exactly
 * as received. After a mid-response fallback, the declined model's thinking, tool calls and
 * unanswered server tool calls before the last `fallback` block are left out, as the API requires.
 */
export function contentForHistory(content: readonly ContentBlock[]): ContentBlockParam[] {
  const lastFallback = content.map(block => block.type).lastIndexOf('fallback')
  if (lastFallback === -1) {
    return content as unknown as ContentBlockParam[]
  }
  const answeredServerCalls = new Set(
    content
      .filter(block => 'tool_use_id' in block && typeof block.tool_use_id === 'string')
      .map(block => (block as { tool_use_id: string }).tool_use_id),
  )
  return content.filter((block, index) => {
    if (index >= lastFallback) {
      return true
    }
    if (PRE_FALLBACK_DROPPED.has(block.type)) {
      return false
    }
    if (block.type === 'server_tool_use') {
      return answeredServerCalls.has(block.id)
    }
    return true
  }) as unknown as ContentBlockParam[]
}

/** The reply text a person reads, with tool calls and thinking left out. */
export function replyText(content: readonly ContentBlock[] | readonly ContentBlockParam[]): string {
  return content
    .filter((block): block is Anthropic.Beta.Messages.BetaTextBlock => block.type === 'text')
    .map(block => block.text)
    .join('')
    .trim()
}

/** Short descriptions of the tools a response used, for the dashboard transcript. */
export function toolActivity(content: readonly ContentBlockParam[]): string[] {
  const activity: string[] = []
  for (const block of content) {
    if (block.type === 'tool_use' || block.type === 'server_tool_use') {
      const input = (block.input ?? {}) as Record<string, unknown>
      const plan = block.name === 'load_plan' && typeof input.id === 'number' ? String(input.id) : undefined
      const detail = plan ?? input.path ?? input.pattern ?? input.name ?? input.query ?? input.url ?? input.file_name ?? input.title
      activity.push(typeof detail === 'string' ? `${block.name}: ${detail}` : block.name)
    }
  }
  return activity
}

// A Java code block of more than three lines breaks the mentor's "never write their code" rule.
// Same measure as the plugin's no-long-java-block eval grader: every line up to the closing fence.
const JAVA_BLOCK = /```java\r?\n((?:(?![ \t]*```)[^\n]*\n)*)/g
export const MAX_JAVA_LINES = 3

/** The longest Java block in a reply, in lines. */
export function longestJavaBlock(text: string): number {
  let longest = 0
  for (const match of text.matchAll(JAVA_BLOCK)) {
    longest = Math.max(longest, match[1]!.split('\n').length - 1)
  }
  return longest
}
