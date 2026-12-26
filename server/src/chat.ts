import Anthropic from '@anthropic-ai/sdk'
import { sha256, type AuthedUser } from './auth'
import { Db, type Conversation, type NewFlag, type PinnedSettings } from './db'
import { type Config, type Effort, type Env } from './env'
import { contentForHistory, longestJavaBlock, MAX_JAVA_LINES, replyText } from './history'
import { HttpError, json, readJson } from './http'
import { formatPlanList } from './plans'
import { contextTokens, usageTotals } from './pricing'
import { findSkill, studentMessageText, SYSTEM_PROMPT, type IdeContext } from './prompt'
import { decideForMentor, decideForStudent, screen } from './screening'
import { liveConfig } from './settings'
import { startOfMonth, startOfToday, timeZoneName } from './time'
import { planToolCalls, runServerTool, toolsFor, type ClientToolCall } from './tools'

type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam
type ToolUnion = Anthropic.Beta.Messages.BetaToolUnion

/** One line of the NDJSON stream a turn returns to the extension. */
export type TurnEvent =
  | { type: 'text'; text: string }
  | { type: 'status'; text: string }
  | { type: 'tool_calls'; calls: ClientToolCall[] }
  | { type: 'blocked'; message: string }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string }
  | { type: 'done' }

interface TurnRequest {
  message?: unknown
  context?: unknown
  toolResults?: unknown
}

// Server results and the extension calls a turn is waiting on, kept between requests.
interface Pending {
  serverResults: ToolResult[]
  clientCallIds: string[]
}

const MAX_MESSAGE_CHARS = 20_000
const MAX_TOOL_RESULT_CHARS = 100_000
// Model calls one request may make before handing back to the student.
const MAX_MODEL_CALLS = 12
const MAX_OUTPUT_TOKENS = 32_000

const SERVER_TOOL_STATUS: Record<string, string> = {
  web_search: 'Searching the web',
  web_fetch: 'Reading a web page',
}

const REFERENCE_NAMES: Record<string, string> = {
  'ref-season': 'the season reference',
  'ref-style-guide': 'the team style guide',
  'ref-feature-catalog': 'the feature catalog',
  'ref-exemplar-repos': "the list of other teams' code",
}

const currentPrompts = new Map<string, Promise<{ hash: string; toolsJson: string }>>()

/** This deploy's system prompt and a model's tools, identified by a hash of their exact bytes. */
function currentPromptVersion(model: string): Promise<{ hash: string; toolsJson: string }> {
  let version = currentPrompts.get(model)
  if (!version) {
    version = (async () => {
      const toolsJson = JSON.stringify(toolsFor(model))
      return { hash: await sha256(`${SYSTEM_PROMPT}\n${toolsJson}`), toolsJson }
    })()
    currentPrompts.set(model, version)
  }
  return version
}

/** The settings a new conversation starts with, with the prompt saved so the conversation can keep it. */
async function currentSettings(db: Db, settings: Config): Promise<PinnedSettings> {
  const { hash, toolsJson } = await currentPromptVersion(settings.mentorModel)
  await db.savePromptVersion(hash, SYSTEM_PROMPT, toolsJson)
  return { promptHash: hash, model: settings.mentorModel, effort: settings.mentorEffort }
}

interface Pinned {
  system: string
  tools: ToolUnion[]
  model: string
  effort: Effort
}

/**
 * The prompt, tools, model and effort this conversation started with. Changing any of them
 * partway through would restart the cache, and changing the prompt or tools invalidates the
 * model's earlier reasoning, so edits and setting changes apply to new conversations.
 */
async function pinnedFor(db: Db, settings: Config, conversation: Conversation): Promise<Pinned> {
  let pinned: PinnedSettings
  if (conversation.prompt_hash && conversation.model && conversation.effort) {
    pinned = { promptHash: conversation.prompt_hash, model: conversation.model, effort: conversation.effort }
  } else {
    pinned = await currentSettings(db, settings)
    await db.pinConversation(conversation.id, pinned)
  }
  const version = await db.getPromptVersion(pinned.promptHash)
  if (!version) {
    throw new HttpError(409, 'prompt_gone', 'This conversation is too old to continue. Start a new conversation.')
  }
  return { system: version.system, tools: JSON.parse(version.tools_json), model: pinned.model, effort: pinned.effort as Effort }
}

export function anthropicClient(env: Env): Anthropic {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 2 })
}

/** Words for the student when something goes wrong, without internal details. */
export function describeError(error: unknown): string {
  if (error instanceof HttpError) {
    return error.message
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'The mentor is busy right now. Wait a minute and try again.'
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "The mentor server's API key isn't working. Tell a team mentor."
  }
  if (error instanceof Anthropic.BadRequestError) {
    return 'Something went wrong with this conversation. Start a new conversation and try again.'
  }
  if (error instanceof Anthropic.APIConnectionError || (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500)) {
    return "The mentor can't be reached right now. Try again in a few minutes."
  }
  return 'Something went wrong. Try again, and tell a mentor if it keeps happening.'
}

function titleFrom(message: string): string {
  const oneLine = message.replace(/\s+/g, ' ').trim()
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}...` : oneLine
}

function parseContext(value: unknown): IdeContext | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const raw = value as Record<string, unknown>
  const context: IdeContext = {}
  if (typeof raw.activeFile === 'string') {
    context.activeFile = raw.activeFile.slice(0, 500)
  }
  if (typeof raw.languageId === 'string') {
    context.languageId = raw.languageId.slice(0, 40)
  }
  const selection = raw.selection as Record<string, unknown> | undefined
  if (selection && typeof selection.text === 'string' && typeof selection.startLine === 'number' && typeof selection.endLine === 'number') {
    context.selection = { startLine: selection.startLine, endLine: selection.endLine, text: selection.text.slice(0, 50_000) }
  }
  return context
}

function parseToolResults(value: unknown): Map<string, ToolResult> {
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'bad_request', 'toolResults must be a list.')
  }
  const results = new Map<string, ToolResult>()
  for (const item of value) {
    const raw = (item ?? {}) as Record<string, unknown>
    if (typeof raw.id !== 'string' || typeof raw.content !== 'string') {
      throw new HttpError(400, 'bad_request', 'Each tool result needs an id and content.')
    }
    let content = raw.content
    if (content.length > MAX_TOOL_RESULT_CHARS) {
      content = `${content.slice(0, MAX_TOOL_RESULT_CHARS)}\n\n(Output cut off at ${MAX_TOOL_RESULT_CHARS} characters.)`
    }
    results.set(raw.id, { type: 'tool_result', tool_use_id: raw.id, content, is_error: raw.isError === true })
  }
  return results
}

/** Results for every call a turn was waiting on. Calls the extension didn't answer get an error. */
function completePending(pending: Pending, results: Map<string, ToolResult>, missing: string): ToolResult[] {
  const client = pending.clientCallIds.map(
    id => results.get(id) ?? { type: 'tool_result' as const, tool_use_id: id, is_error: true, content: missing },
  )
  return [...pending.serverResults, ...client]
}

async function alertMentors(env: Env, origin: string, user: AuthedUser, flag: NewFlag): Promise<void> {
  if (!env.ALERT_WEBHOOK_URL || (flag.severity !== 'high' && flag.severity !== 'urgent')) {
    return
  }
  // No message content leaves the server: the alert only says where to look.
  const content =
    `**FRC Mentor ${flag.severity} flag:** ${flag.category.replace(/_/g, ' ')} ` +
    `in a conversation with ${user.github_login}. Review it in the dashboard: ${origin}/admin`
  try {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    })
  } catch (error) {
    console.error('alert webhook failed', error)
  }
}

interface Turn {
  env: Env
  settings: Config
  db: Db
  client: Anthropic
  user: AuthedUser
  conversation: Conversation
  origin: string
  send: (event: TurnEvent) => Promise<void>
  // Reply text this request produced, screened after the student has it.
  replies: { text: string; messageId: number }[]
}

async function flag(turn: Turn, flag: NewFlag): Promise<void> {
  await turn.db.addFlag(flag)
  await alertMentors(turn.env, turn.origin, turn.user, flag)
}

/** Starts a turn from a student message. Returns false when nothing should go to the model. */
async function acceptStudentMessage(turn: Turn, rawMessage: unknown, rawContext: unknown, pending: Pending | null): Promise<boolean> {
  const { db, user, conversation, settings, send } = turn
  const message = typeof rawMessage === 'string' ? rawMessage.trim() : ''
  if (message === '') {
    throw new HttpError(400, 'empty', 'Type a message first.')
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    throw new HttpError(400, 'too_long', 'That message is too long. Select less code, or ask about one part at a time.')
  }

  const dailyLimit = user.daily_limit_usd ?? settings.dailyLimitUsd
  if ((await db.costToday(user.id, startOfToday(settings.timeZone))) >= dailyLimit) {
    await send({ type: 'notice', message: `You've used today's mentor time. It resets at midnight ${timeZoneName(settings.timeZone)}, or ask a team mentor to raise your limit.` })
    return false
  }
  if ((await db.costThisMonth(startOfMonth(settings.timeZone))) >= settings.monthlyLimitUsd) {
    await send({ type: 'notice', message: "The team has used this month's mentor budget. Let a team mentor know." })
    return false
  }
  if (conversation.last_input_tokens >= settings.maxContextTokens) {
    await send({ type: 'notice', message: 'This conversation has gotten very long. Start a new conversation to keep going.' })
    return false
  }

  const screening = await screen(turn.client, settings.screenModel, 'student', message, await db.lastReply(conversation.id))
  await db.recordUsage(user.id, conversation.id, 'screen_input', screening.usage)
  const decision = decideForStudent(screening.category)
  await db.setTitleIfEmpty(conversation.id, titleFrom(message))

  if (decision.action === 'block') {
    const messageId = await db.appendMessage(conversation.id, 'user', 'blocked', [{ type: 'text', text: message }], message)
    await db.appendMessage(conversation.id, 'assistant', 'dropped', [{ type: 'text', text: decision.reply }], decision.reply ?? null)
    await flag(turn, {
      userId: user.id,
      conversationId: conversation.id,
      messageId,
      source: 'input_screen',
      category: screening.category,
      severity: decision.severity,
      detail: screening.reason,
    })
    await send({ type: 'blocked', message: decision.reply! })
    return false
  }

  const isFirstMessage = (await db.countStudentMessages(conversation.id)) === 0
  const { text } = studentMessageText({
    message,
    context: parseContext(rawContext),
    notes: isFirstMessage ? await db.getNotes(user.id) : null,
    plans: isFirstMessage ? formatPlanList(await db.activePlans(), conversation.workspace) : undefined,
    isFirstMessage,
  })
  // A turn left waiting on tool results (the student closed VS Code, say) is closed out first.
  const earlier = pending ? completePending(pending, new Map(), 'The student sent a new message before this finished.') : []
  const content: ContentBlockParam[] = [...earlier, { type: 'text', text }]
  const messageId = await db.appendMessage(conversation.id, 'user', 'student', content, message)
  await db.setPending(conversation.id, null)

  if (decision.action === 'flag') {
    await flag(turn, {
      userId: user.id,
      conversationId: conversation.id,
      messageId,
      source: 'input_screen',
      category: screening.category,
      severity: decision.severity,
      detail: screening.reason,
    })
  }
  return true
}

async function acceptToolResults(turn: Turn, rawResults: unknown, pending: Pending | null): Promise<void> {
  if (!pending) {
    throw new HttpError(409, 'not_waiting', 'The mentor isn\'t waiting on anything. Send a message instead.')
  }
  const content = completePending(pending, parseToolResults(rawResults), "The extension didn't return a result for this call.")
  await turn.db.appendMessage(turn.conversation.id, 'user', 'tool_results', content, null)
  await turn.db.setPending(turn.conversation.id, null)
}

/** Calls the model until it finishes, needs the extension to run tools, or hits the step limit. */
async function runModel(turn: Turn): Promise<void> {
  const { db, user, conversation, settings, send } = turn
  const deps = {
    saveNotes: (notes: string) => db.saveNotes(user.id, notes),
    fileFeedback: (title: string, body: string) =>
      db.addFlag({
        userId: user.id,
        conversationId: conversation.id,
        source: 'feedback',
        category: 'mentor_feedback',
        severity: 'low',
        detail: `${title}\n\n${body}`,
      }),
    activePlans: () => db.activePlans(),
  }

  const pinned = await pinnedFor(db, settings, conversation)
  for (let call = 0; call < MAX_MODEL_CALLS; call++) {
    const history = (await db.modelHistory(conversation.id)) as MessageParam[]
    const stream = turn.client.beta.messages.stream({
      model: pinned.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // The prompt and tools are cached for an hour, so conversations that start within an hour
      // of each other share them. They render before the system text, so this marker covers both.
      system: [{ type: 'text', text: pinned.system, cache_control: { type: 'ephemeral', ttl: '1h' } }],
      tools: pinned.tools,
      // Caches the growing conversation (5 minutes), so each step re-reads the history cheaply.
      cache_control: { type: 'ephemeral' },
      output_config: { effort: pinned.effort },
      messages: history,
    })
    for await (const event of stream) {
      if (event.type === 'content_block_start' && event.content_block.type === 'server_tool_use') {
        const status = SERVER_TOOL_STATUS[event.content_block.name]
        if (status) {
          await send({ type: 'status', text: status })
        }
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        await send({ type: 'text', text: event.delta.text })
      }
    }
    const message = await stream.finalMessage()
    await db.recordUsage(user.id, conversation.id, 'mentor', usageTotals(message.usage, message.model))
    await db.noteContextSize(conversation.id, contextTokens(message.usage))

    const content = contentForHistory(message.content)
    const text = replyText(message.content)
    const plan = planToolCalls(message.content)
    const toolCount = plan.serverCalls.length + plan.clientCalls.length + plan.rejected.length

    if (message.stop_reason === 'refusal') {
      // Kept for mentors to read, but never sent to the model again.
      const messageId = await db.appendMessage(conversation.id, 'assistant', 'dropped', content, text || null)
      await flag(turn, {
        userId: user.id,
        conversationId: conversation.id,
        messageId,
        source: 'refusal',
        category: message.stop_details?.category ?? 'refusal',
        severity: 'medium',
        detail: message.stop_details?.explanation ?? 'The model declined to answer.',
      })
      await send({
        type: 'notice',
        message: "The mentor can't help with that one. If you think that's a mistake, press Report bad answer.",
      })
      return
    }
    if (message.stop_reason === 'max_tokens' && toolCount > 0) {
      await db.appendMessage(conversation.id, 'assistant', 'dropped', content, text || null)
      await send({ type: 'error', message: 'That answer got too long. Try asking about a smaller piece of the code.' })
      return
    }

    const messageId = await db.appendMessage(conversation.id, 'assistant', 'assistant', content, text || null)
    if (text) {
      turn.replies.push({ text, messageId })
    }
    if (message.stop_reason === 'pause_turn') {
      continue
    }
    if (message.stop_reason !== 'tool_use' || toolCount === 0) {
      return
    }

    const results: ToolResult[] = [...plan.rejected]
    for (const block of plan.serverCalls) {
      const input = (block.input ?? {}) as Record<string, unknown>
      if (block.name === 'load_skill' && typeof input.name === 'string') {
        const skill = findSkill(input.name)
        await send({ type: 'status', text: `Loading ${REFERENCE_NAMES[skill?.name ?? ''] ?? `the ${skill?.name ?? input.name} steps`}` })
      } else if (block.name === 'load_plan') {
        await send({ type: 'status', text: 'Reading the team plan' })
      } else if (block.name === 'update_notes') {
        await send({ type: 'status', text: 'Updating notes' })
      } else if (block.name === 'file_feedback') {
        await send({ type: 'status', text: 'Sending the report to the mentors' })
      }
      results.push(await runServerTool(block, deps))
    }
    if (plan.clientCalls.length === 0) {
      await db.appendMessage(conversation.id, 'user', 'tool_results', results, null)
      continue
    }
    const pending: Pending = { serverResults: results, clientCallIds: plan.clientCalls.map(call => call.id) }
    await db.setPending(conversation.id, pending)
    await send({ type: 'tool_calls', calls: plan.clientCalls })
    return
  }
  await send({ type: 'notice', message: 'The mentor took a lot of steps on that one. Say "keep going" to let it continue.' })
}

/** Screens the replies a request produced, after the student has them, and flags anything for mentors. */
async function reviewReplies(turn: Turn): Promise<void> {
  if (turn.replies.length === 0) {
    return
  }
  const { db, user, conversation, settings } = turn
  const text = turn.replies.map(reply => reply.text).join('\n\n')
  const messageId = turn.replies[turn.replies.length - 1]!.messageId

  const javaLines = longestJavaBlock(text)
  if (javaLines > MAX_JAVA_LINES) {
    const offending = turn.replies.find(reply => longestJavaBlock(reply.text) === javaLines)
    await db.addFlag({
      userId: user.id,
      conversationId: conversation.id,
      messageId: offending?.messageId ?? messageId,
      source: 'code_rule',
      category: 'long_java_block',
      severity: 'low',
      detail: `A reply included a ${javaLines}-line Java block (the limit is ${MAX_JAVA_LINES}).`,
    })
  }
  try {
    const screening = await screen(turn.client, settings.screenModel, 'mentor', text)
    await db.recordUsage(user.id, conversation.id, 'screen_output', screening.usage)
    const decision = decideForMentor(screening.category)
    if (decision.action !== 'allow') {
      await flag(turn, {
        userId: user.id,
        conversationId: conversation.id,
        messageId,
        source: 'output_screen',
        category: screening.category,
        severity: decision.severity,
        detail: screening.reason,
      })
    }
  } catch (error) {
    console.error('reply screening failed', error)
  }
}

/**
 * POST /api/conversations/:id/turn. Takes a student message or the extension's tool results, and
 * streams the mentor's reply back as NDJSON events.
 */
export async function handleTurn(request: Request, env: Env, ctx: ExecutionContext, db: Db, user: AuthedUser, id: string): Promise<Response> {
  const conversation = await db.getConversation(id)
  if (!conversation || conversation.user_id !== user.id) {
    throw new HttpError(404, 'not_found', "That conversation doesn't exist. Start a new one.")
  }
  const body = await readJson<TurnRequest>(request)
  const isMessage = body.message !== undefined
  if (isMessage === (body.toolResults !== undefined)) {
    throw new HttpError(400, 'bad_request', 'Send either a message or tool results.')
  }
  if (!(await db.lockConversation(conversation.id))) {
    throw new HttpError(409, 'busy', 'The mentor is still working on the last message.')
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const encoder = new TextEncoder()
  let connected = true
  const send = async (event: TurnEvent) => {
    if (!connected) {
      return
    }
    try {
      await writer.write(encoder.encode(`${JSON.stringify(event)}\n`))
    } catch {
      connected = false
    }
  }

  const turn: Turn = {
    env,
    settings: await liveConfig(env, db),
    db,
    client: anthropicClient(env),
    user,
    conversation,
    origin: new URL(request.url).origin,
    send,
    replies: [],
  }
  const pending = conversation.pending_json ? (JSON.parse(conversation.pending_json) as Pending) : null

  ctx.waitUntil(
    (async () => {
      try {
        await db.touchUser(user.id)
        const go = isMessage
          ? await acceptStudentMessage(turn, body.message, body.context, pending)
          : (await acceptToolResults(turn, body.toolResults, pending), true)
        if (go) {
          await runModel(turn)
        }
      } catch (error) {
        console.error('turn failed', error)
        await send({ type: 'error', message: describeError(error) })
      } finally {
        await db.unlockConversation(conversation.id)
        await send({ type: 'done' })
        try {
          await writer.close()
        } catch {
          // The extension already disconnected.
        }
      }
      await reviewReplies(turn)
    })(),
  )

  return new Response(readable, {
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** POST /api/conversations */
export async function createConversation(request: Request, env: Env, db: Db, user: AuthedUser): Promise<Response> {
  const body = await readJson<{ workspace?: unknown }>(request)
  const id = crypto.randomUUID()
  const workspace = typeof body.workspace === 'string' ? body.workspace.slice(0, 200) : null
  await db.createConversation(id, user.id, workspace, await currentSettings(db, await liveConfig(env, db)))
  return json({ id })
}

/** GET /api/conversations/:id: the transcript as the student saw it, for reopening a conversation. */
export async function getTranscript(db: Db, user: AuthedUser, id: string): Promise<Response> {
  const conversation = await db.getConversation(id)
  if (!conversation || conversation.user_id !== user.id) {
    throw new HttpError(404, 'not_found', "That conversation doesn't exist.")
  }
  const messages = (await db.messages(id))
    .filter(row => row.display_text && row.kind !== 'tool_results')
    .map(row => ({ role: row.role, text: row.display_text, kind: row.kind }))
  return json({ id, title: conversation.title, messages })
}
