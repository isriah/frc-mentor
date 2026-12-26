import { API_TOKEN_DAYS, randomToken, sha256, type AuthedUser } from './auth'
import type { Db, Role } from './db'
import { config, EFFORTS, type Env } from './env'
import { toolActivity } from './history'
import { HttpError, json, optionalString, readJson } from './http'
import { parsePlanFields, planHeadings } from './plans'
import { liveConfig, MODEL_CHOICES, normalizeSetting, SETTING_KEYS, type SettingKey } from './settings'
import { localDate, startOfMonth, startOfToday, timeZoneName } from './time'

// The mentor API behind the dashboard and the frc-mentor-tools report skill.

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const MAX_EXPORT_TEXT = 2_000

function days(url: URL, fallback: number, max = 366): number {
  const value = Number(url.searchParams.get('days') ?? fallback)
  return Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), max) : fallback
}

function since(dayCount: number): string {
  return `-${dayCount} days`
}

async function all<T = Record<string, unknown>>(statement: D1PreparedStatement): Promise<T[]> {
  return (await statement.all<T>()).results
}

function clip(text: string | null, max: number): string | null {
  return text && text.length > max ? `${text.slice(0, max)}... (${text.length - max} more characters)` : text
}

async function overview(env: Env, db: Db, d1: D1Database, url: URL): Promise<Response> {
  const period = days(url, 30)
  const settings = await liveConfig(env, db)
  const range = since(period)
  const totals = await d1
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE created_at >= datetime('now', ?1)) AS cost_period,
         (SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE created_at >= ?2) AS cost_today,
         (SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE created_at >= ?3) AS cost_month,
         (SELECT COUNT(DISTINCT c.user_id) FROM conversations c JOIN users u ON u.id = c.user_id
            WHERE c.updated_at >= datetime('now', ?1) AND u.role = 'student') AS active_students,
         (SELECT COUNT(*) FROM conversations WHERE updated_at >= datetime('now', ?1)) AS conversations,
         (SELECT COUNT(*) FROM messages WHERE kind IN ('student', 'blocked') AND created_at >= datetime('now', ?1)) AS student_messages,
         (SELECT COUNT(*) FROM messages WHERE kind = 'blocked' AND created_at >= datetime('now', ?1)) AS blocked_messages,
         (SELECT COUNT(*) FROM flags WHERE status = 'open') AS open_flags,
         (SELECT COUNT(*) FROM flags WHERE status = 'open' AND severity IN ('high', 'urgent')) AS serious_flags`,
    )
    .bind(range, startOfToday(settings.timeZone), startOfMonth(settings.timeZone))
    .first()
  // SQLite has no time zones, so add up by UTC hour and move each hour to its local day here.
  const hourly = await all<{ hour: string; cost: number; mentor_calls: number }>(
    d1
      .prepare(
        `SELECT strftime('%Y-%m-%d %H:00:00', created_at) AS hour, SUM(cost_usd) AS cost,
                SUM(CASE WHEN purpose = 'mentor' THEN 1 ELSE 0 END) AS mentor_calls
           FROM usage WHERE created_at >= datetime(?, ?) GROUP BY hour`,
      )
      .bind(startOfToday(settings.timeZone), `-${period - 1} days`),
  )
  const byDay = new Map<string, { day: string; cost: number; mentor_calls: number }>()
  for (const row of hourly) {
    const day = localDate(settings.timeZone, row.hour)
    const entry = byDay.get(day) ?? { day, cost: 0, mentor_calls: 0 }
    entry.cost += row.cost
    entry.mentor_calls += row.mentor_calls
    byDay.set(day, entry)
  }
  const daily = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
  const byPurpose = await all(
    d1
      .prepare(
        `SELECT purpose, model, COUNT(*) AS calls, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
                SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_write_tokens) AS cache_write_tokens,
                SUM(web_searches) AS web_searches, SUM(cost_usd) AS cost
           FROM usage WHERE created_at >= datetime('now', ?) GROUP BY purpose, model ORDER BY cost DESC`,
      )
      .bind(range),
  )
  const topStudents = await all(
    d1
      .prepare(
        `SELECT u.id, u.github_login, u.label, SUM(g.cost_usd) AS cost,
                COUNT(DISTINCT g.conversation_id) AS conversations
           FROM usage g JOIN users u ON u.id = g.user_id
          WHERE g.created_at >= datetime('now', ?)
          GROUP BY u.id ORDER BY cost DESC LIMIT 10`,
      )
      .bind(range),
  )
  return json({
    days: period,
    limits: { dailyUsd: settings.dailyLimitUsd, monthlyUsd: settings.monthlyLimitUsd },
    timeZone: { id: settings.timeZone, name: timeZoneName(settings.timeZone), today: localDate(settings.timeZone, new Date()) },
    models: { mentor: settings.mentorModel, effort: settings.mentorEffort, screen: settings.screenModel },
    totals,
    daily,
    byPurpose,
    topStudents,
  })
}

/** GET /admin/api/settings: the live values, where each comes from, the choices, and recent changes. */
async function getSettings(env: Env, db: Db): Promise<Response> {
  const defaults = config(env)
  const live = await liveConfig(env, db)
  const saved = Object.fromEntries((await db.settingDetails()).map(row => [row.key, row]))
  const entry = (key: SettingKey, value: string | number, fallback: string | number) => ({
    value,
    default: fallback,
    changedBy: saved[key]?.updated_by ?? null,
    changedAt: saved[key]?.updated_at ?? null,
    fromDashboard: key in saved,
  })
  return json({
    settings: {
      mentor_model: entry('mentor_model', live.mentorModel, defaults.mentorModel),
      mentor_effort: entry('mentor_effort', live.mentorEffort, defaults.mentorEffort),
      daily_limit_usd: entry('daily_limit_usd', live.dailyLimitUsd, defaults.dailyLimitUsd),
      monthly_limit_usd: entry('monthly_limit_usd', live.monthlyLimitUsd, defaults.monthlyLimitUsd),
    },
    choices: { models: MODEL_CHOICES, efforts: EFFORTS },
    history: await db.settingHistory(20),
  })
}

/** PATCH /admin/api/settings: { key: value } to change, { key: null } to go back to the default. */
async function updateSettings(request: Request, env: Env, db: Db, me: AuthedUser): Promise<Response> {
  const body = await readJson(request)
  const changes: [SettingKey, string | null][] = []
  for (const [key, value] of Object.entries(body)) {
    if (!SETTING_KEYS.includes(key as SettingKey)) {
      throw new HttpError(400, 'bad_setting', `There's no setting called ${key}.`)
    }
    changes.push([key as SettingKey, value === null ? null : normalizeSetting(key as SettingKey, value)])
  }
  for (const [key, value] of changes) {
    await db.setSetting(key, value, me.id)
  }
  return getSettings(env, db)
}

/** GET /admin/api/plans: every plan, with the headings the mentor sees before loading it. */
async function listPlans(db: Db): Promise<Response> {
  const plans = await db.listPlans()
  return json(plans.map(({ content, ...plan }) => ({ ...plan, characters: content.length, headings: planHeadings(content) })))
}

async function planDetail(db: Db, id: number, status = 200): Promise<Response> {
  const plan = await db.getPlan(id)
  if (!plan) {
    throw new HttpError(404, 'not_found', 'No plan with that id.')
  }
  return json(plan, status)
}

/** POST /admin/api/plans: { title, content, workspace?, active? } */
async function addPlan(request: Request, db: Db, me: AuthedUser): Promise<Response> {
  const { title, content, workspace = null, active = true } = parsePlanFields(await readJson(request))
  if (title === undefined || content === undefined) {
    throw new HttpError(400, 'bad_plan', 'A plan needs a title and its text.')
  }
  return planDetail(db, await db.addPlan({ title, content, workspace, active }, me.id), 201)
}

/** PATCH /admin/api/plans/:id: any of the fields above. */
async function updatePlan(request: Request, db: Db, me: AuthedUser, id: number): Promise<Response> {
  const changes = parsePlanFields(await readJson(request))
  const plan = await db.getPlan(id)
  if (!plan) {
    throw new HttpError(404, 'not_found', 'No plan with that id.')
  }
  const current = { title: plan.title, workspace: plan.workspace, content: plan.content, active: plan.active === 1 }
  await db.updatePlan(id, { ...current, ...changes }, me.id)
  return planDetail(db, id)
}

async function addUser(request: Request, db: Db): Promise<Response> {
  const body = await readJson(request)
  const login = (optionalString(body.login, 60) ?? '').trim().replace(/^@/, '')
  if (!LOGIN.test(login)) {
    throw new HttpError(400, 'bad_login', 'Enter a GitHub username, like octocat.')
  }
  const role: Role = body.role === 'mentor' ? 'mentor' : 'student'
  if (await db.findUserByLogin(login)) {
    throw new HttpError(409, 'exists', `${login} is already on the roster.`)
  }
  const user = await db.addUser(login, role, optionalString(body.label, 120)?.trim() || null)
  return json(user, 201)
}

async function updateUser(request: Request, db: Db, me: AuthedUser, id: number): Promise<Response> {
  const body = await readJson(request)
  const target = await db.getUser(id)
  if (!target) {
    throw new HttpError(404, 'not_found', 'No one on the roster with that id.')
  }
  if (target.id === me.id && (body.active === false || body.role === 'student')) {
    throw new HttpError(400, 'self', "You can't remove your own mentor access.")
  }
  const changes: Parameters<Db['updateUser']>[1] = {}
  if (typeof body.active === 'boolean') {
    changes.active = body.active
  }
  if (body.role === 'student' || body.role === 'mentor') {
    changes.role = body.role
  }
  if (body.label !== undefined) {
    changes.label = optionalString(body.label, 120)?.trim() || null
  }
  if (body.daily_limit_usd !== undefined) {
    const limit = body.daily_limit_usd === null || body.daily_limit_usd === '' ? null : Number(body.daily_limit_usd)
    if (limit !== null && (!Number.isFinite(limit) || limit < 0)) {
      throw new HttpError(400, 'bad_limit', 'The daily limit must be a dollar amount, or empty for the default.')
    }
    changes.daily_limit_usd = limit
  }
  await db.updateUser(id, changes)
  return json(await db.getUser(id))
}

async function listConversations(d1: D1Database, url: URL): Promise<Response> {
  const period = days(url, 30)
  const userId = Number(url.searchParams.get('user') ?? 0)
  const flaggedOnly = url.searchParams.get('flagged') === '1'
  const rows = await all(
    d1
      .prepare(
        `SELECT c.id, c.title, c.created_at, c.updated_at, u.id AS user_id, u.github_login, u.label,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.kind IN ('student', 'blocked')) AS student_messages,
                (SELECT COALESCE(SUM(cost_usd), 0) FROM usage g WHERE g.conversation_id = c.id) AS cost,
                (SELECT COUNT(*) FROM flags f WHERE f.conversation_id = c.id AND f.status = 'open') AS open_flags
           FROM conversations c JOIN users u ON u.id = c.user_id
          WHERE c.updated_at >= datetime('now', ?1) AND (?2 = 0 OR c.user_id = ?2)
          ORDER BY c.updated_at DESC LIMIT 300`,
      )
      .bind(since(period), Number.isFinite(userId) ? userId : 0),
  )
  return json(flaggedOnly ? rows.filter(row => Number(row.open_flags) > 0) : rows)
}

async function conversationDetail(d1: D1Database, db: Db, id: string): Promise<Response> {
  const conversation = await d1
    .prepare(
      `SELECT c.id, c.title, c.workspace, c.created_at, c.updated_at, u.id AS user_id, u.github_login, u.label
         FROM conversations c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    )
    .bind(id)
    .first()
  if (!conversation) {
    throw new HttpError(404, 'not_found', 'No conversation with that id. It may have passed the retention period.')
  }
  const messages = (await db.messages(id)).map(row => {
    const content = JSON.parse(row.content_json)
    return {
      id: row.id,
      seq: row.seq,
      role: row.role,
      kind: row.kind,
      text: row.display_text,
      tools: Array.isArray(content) ? toolActivity(content) : [],
      created_at: row.created_at,
    }
  })
  const flags = await all(d1.prepare('SELECT * FROM flags WHERE conversation_id = ? ORDER BY created_at').bind(id))
  const usage = await d1
    .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS calls FROM usage WHERE conversation_id = ?')
    .bind(id)
    .first()
  return json({ conversation, messages, flags, usage })
}

async function listFlags(d1: D1Database, url: URL): Promise<Response> {
  const status = url.searchParams.get('status') ?? 'open'
  const source = url.searchParams.get('source') ?? ''
  const rows = await all(
    d1
      .prepare(
        `SELECT f.*, u.github_login, u.label, c.title AS conversation_title, r.github_login AS resolved_by_login,
                m.display_text AS message_text
           FROM flags f JOIN users u ON u.id = f.user_id
           LEFT JOIN conversations c ON c.id = f.conversation_id
           LEFT JOIN users r ON r.id = f.resolved_by
           LEFT JOIN messages m ON m.id = f.message_id
          WHERE (?1 = 'all' OR f.status = ?1) AND (?2 = '' OR f.source = ?2)
          ORDER BY CASE f.severity WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, f.created_at DESC
          LIMIT 300`,
      )
      .bind(status, source),
  )
  return json(rows.map(row => ({ ...row, message_text: clip(row.message_text as string | null, 600) })))
}

async function updateFlag(request: Request, d1: D1Database, me: AuthedUser, id: number): Promise<Response> {
  const body = await readJson(request)
  if (body.status !== 'open' && body.status !== 'resolved') {
    throw new HttpError(400, 'bad_status', 'Status must be open or resolved.')
  }
  const note = optionalString(body.note, 2_000)?.trim() || null
  const result =
    body.status === 'resolved'
      ? await d1
          .prepare(
            "UPDATE flags SET status = 'resolved', resolution_note = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ?",
          )
          .bind(note, me.id, id)
          .run()
      : await d1
          .prepare("UPDATE flags SET status = 'open', resolution_note = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?")
          .bind(id)
          .run()
  if (result.meta.changes === 0) {
    throw new HttpError(404, 'not_found', 'No flag with that id.')
  }
  return json(await d1.prepare('SELECT * FROM flags WHERE id = ?').bind(id).first())
}

/** GET /admin/api/export: one period's activity in one document, for the report skill. */
async function exportPeriod(d1: D1Database, url: URL): Promise<Response> {
  const period = days(url, 7, 31)
  const range = since(period)
  const users = await all(
    d1
      .prepare(
        `SELECT u.github_login AS login, u.role, u.label,
                COALESCE(SUM(g.cost_usd), 0) AS cost_usd, COUNT(g.id) AS model_calls,
                COUNT(DISTINCT g.conversation_id) AS conversations
           FROM users u LEFT JOIN usage g ON g.user_id = u.id AND g.created_at >= datetime('now', ?)
          WHERE u.active = 1 GROUP BY u.id ORDER BY cost_usd DESC`,
      )
      .bind(range),
  )
  const conversations = await all<{ id: string; title: string; login: string; created_at: string; updated_at: string }>(
    d1
      .prepare(
        `SELECT c.id, c.title, u.github_login AS login, c.created_at, c.updated_at
           FROM conversations c JOIN users u ON u.id = c.user_id
          WHERE c.updated_at >= datetime('now', ?) ORDER BY c.updated_at LIMIT 400`,
      )
      .bind(range),
  )
  const messages = await all<{ conversation_id: string; role: string; kind: string; display_text: string | null; content_json: string }>(
    d1
      .prepare(
        `SELECT m.conversation_id, m.role, m.kind, m.display_text, m.content_json
           FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.updated_at >= datetime('now', ?) ORDER BY m.conversation_id, m.seq`,
      )
      .bind(range),
  )
  const byConversation = new Map<string, unknown[]>()
  for (const row of messages) {
    const content = JSON.parse(row.content_json)
    const tools = Array.isArray(content) ? toolActivity(content) : []
    if (!row.display_text && tools.length === 0) {
      continue
    }
    const list = byConversation.get(row.conversation_id) ?? []
    list.push({ role: row.role, kind: row.kind, text: clip(row.display_text, MAX_EXPORT_TEXT), tools })
    byConversation.set(row.conversation_id, list)
  }
  const flags = await all(
    d1
      .prepare(
        `SELECT f.id, f.source, f.category, f.severity, f.status, f.detail, f.created_at, f.conversation_id,
                u.github_login AS login
           FROM flags f JOIN users u ON u.id = f.user_id
          WHERE f.created_at >= datetime('now', ?) ORDER BY f.created_at`,
      )
      .bind(range),
  )
  const totals = await d1
    .prepare(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd, COUNT(*) AS model_calls, SUM(web_searches) AS web_searches
         FROM usage WHERE created_at >= datetime('now', ?)`,
    )
    .bind(range)
    .first()
  return json({
    period: { days: period, generated_at: new Date().toISOString() },
    totals,
    users,
    flags,
    conversations: conversations.map(conversation => ({ ...conversation, messages: byConversation.get(conversation.id) ?? [] })),
  })
}

async function createApiToken(request: Request, db: Db, me: AuthedUser): Promise<Response> {
  const body = await readJson(request)
  const label = optionalString(body.label, 80)?.trim() || 'Reports'
  const token = randomToken()
  const expiresAt = await db.createSession(me.id, 'api', await sha256(token), API_TOKEN_DAYS, label)
  return json({ token, label, expiresAt }, 201)
}

/** Routes /admin/api/*. The caller has already checked the user is a signed-in mentor. */
export async function handleAdmin(request: Request, env: Env, db: Db, me: AuthedUser, path: string): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method
  // Browsers can't add this header to a cross-site form post, so it blocks request forgery.
  if (method !== 'GET' && request.headers.get('x-frc-mentor') !== '1') {
    throw new HttpError(403, 'missing_header', 'Missing the x-frc-mentor header.')
  }
  const d1 = env.DB
  let match: RegExpExecArray | null

  if (path === '/me' && method === 'GET') {
    const settings = config(env)
    return json({ login: me.github_login, id: me.id, githubOrg: settings.githubOrg, timeZone: timeZoneName(settings.timeZone) })
  }
  if (path === '/overview' && method === 'GET') {
    return overview(env, db, d1, url)
  }
  if (path === '/settings' && method === 'GET') {
    return getSettings(env, db)
  }
  if (path === '/settings' && method === 'PATCH') {
    return updateSettings(request, env, db, me)
  }
  if (path === '/plans' && method === 'GET') {
    return listPlans(db)
  }
  if (path === '/plans' && method === 'POST') {
    return addPlan(request, db, me)
  }
  if ((match = /^\/plans\/(\d+)$/.exec(path)) && method === 'GET') {
    return planDetail(db, Number(match[1]))
  }
  if ((match = /^\/plans\/(\d+)$/.exec(path)) && method === 'PATCH') {
    return updatePlan(request, db, me, Number(match[1]))
  }
  if ((match = /^\/plans\/(\d+)$/.exec(path)) && method === 'DELETE') {
    if (!(await db.deletePlan(Number(match[1])))) {
      throw new HttpError(404, 'not_found', 'No plan with that id.')
    }
    return json({ deleted: true })
  }
  if (path === '/users' && method === 'GET') {
    return json(await db.rosterSummary(startOfToday((await liveConfig(env, db)).timeZone)))
  }
  if (path === '/users' && method === 'POST') {
    return addUser(request, db)
  }
  if ((match = /^\/users\/(\d+)$/.exec(path)) && method === 'PATCH') {
    return updateUser(request, db, me, Number(match[1]))
  }
  if ((match = /^\/notes\/(\d+)$/.exec(path)) && method === 'GET') {
    return json({ notes: await db.getNotes(Number(match[1])) })
  }
  if (path === '/conversations' && method === 'GET') {
    return listConversations(d1, url)
  }
  if ((match = /^\/conversations\/([\w-]+)$/.exec(path)) && method === 'GET') {
    return conversationDetail(d1, db, match[1]!)
  }
  if (path === '/flags' && method === 'GET') {
    return listFlags(d1, url)
  }
  if ((match = /^\/flags\/(\d+)$/.exec(path)) && method === 'PATCH') {
    return updateFlag(request, d1, me, Number(match[1]))
  }
  if (path === '/export' && method === 'GET') {
    return exportPeriod(d1, url)
  }
  if (path === '/tokens' && method === 'GET') {
    return json(await db.listApiTokens(me.id))
  }
  if (path === '/tokens' && method === 'POST') {
    return createApiToken(request, db, me)
  }
  if ((match = /^\/tokens\/(\d+)$/.exec(path)) && method === 'DELETE') {
    if (!(await db.deleteApiToken(me.id, Number(match[1])))) {
      throw new HttpError(404, 'not_found', 'No token with that id.')
    }
    return json({ deleted: true })
  }
  throw new HttpError(404, 'not_found', 'Not found.')
}
