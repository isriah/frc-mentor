import type { Plan, PlanFields } from './plans'
import type { UsageTotals } from './pricing'

// Times are SQLite's datetime('now') format, in UTC: "2026-10-30 14:05:00".
// Spending days and months start at midnight in the team's time zone; callers pass that moment (see time.ts).

export type Role = 'student' | 'mentor'
export type SessionKind = 'extension' | 'dashboard' | 'api'
export type MessageKind = 'student' | 'tool_results' | 'assistant' | 'blocked' | 'dropped'
export type FlagSource = 'input_screen' | 'output_screen' | 'code_rule' | 'refusal' | 'feedback'
export type Severity = 'low' | 'medium' | 'high' | 'urgent'

export interface User {
  id: number
  github_login: string
  github_id: number | null
  role: Role
  active: number
  label: string | null
  daily_limit_usd: number | null
  disclosure_accepted_at: string | null
  created_at: string
  last_seen_at: string | null
  // 1 when the person got in through GitHub org membership rather than a mentor adding them.
  via_org: number
  // The extension version they last used; null before 0.1.3, which started reporting it.
  extension_version: string | null
}

export interface Conversation {
  id: string
  user_id: number
  title: string | null
  workspace: string | null
  created_at: string
  updated_at: string
  last_input_tokens: number
  pending_json: string | null
  busy_until: string | null
  // What the conversation started with; null on conversations from before migration 0002.
  prompt_hash: string | null
  model: string | null
  effort: string | null
}

export interface PinnedSettings {
  promptHash: string
  model: string
  effort: string
}

export interface MessageRow {
  id: number
  seq: number
  role: 'user' | 'assistant'
  kind: MessageKind
  content_json: string
  display_text: string | null
  created_at: string
}

export interface NewFlag {
  userId: number
  conversationId?: string | null
  messageId?: number | null
  source: FlagSource
  category: string
  severity: Severity
  detail?: string | null
}

export class Db {
  constructor(private readonly db: D1Database) {}

  // ---- Users ----

  getUser(id: number): Promise<User | null> {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>()
  }

  /** Finds a roster entry by GitHub account id, or by username for entries a mentor added by name. */
  findRosterUser(githubId: number, login: string): Promise<User | null> {
    return this.db
      .prepare('SELECT * FROM users WHERE github_id = ? OR (github_id IS NULL AND github_login = ?) ORDER BY github_id IS NULL LIMIT 1')
      .bind(githubId, login)
      .first<User>()
  }

  findUserByLogin(login: string): Promise<User | null> {
    return this.db.prepare('SELECT * FROM users WHERE github_login = ?').bind(login).first<User>()
  }

  /** Records the GitHub account id the first time a person signs in, and their current username. */
  async linkGithub(userId: number, githubId: number, login: string): Promise<void> {
    await this.db.prepare('UPDATE users SET github_id = ?, github_login = ? WHERE id = ?').bind(githubId, login, userId).run()
  }

  /** Adds or promotes a mentor listed in MENTOR_GITHUB_LOGINS. */
  async ensureMentor(githubId: number | null, login: string): Promise<User> {
    await this.db
      .prepare(
        `INSERT INTO users (github_login, github_id, role) VALUES (?, ?, 'mentor')
         ON CONFLICT (github_login) DO UPDATE SET role = 'mentor', active = 1, github_id = COALESCE(excluded.github_id, github_id)`,
      )
      .bind(login, githubId)
      .run()
    return (await this.findUserByLogin(login))!
  }

  /** Adds a member of GITHUB_ORG as a student the first time they sign in. Null if the username is taken. */
  async addOrgMember(githubId: number, login: string): Promise<User | null> {
    await this.db
      .prepare(`INSERT INTO users (github_login, github_id, role, via_org) VALUES (?, ?, 'student', 1) ON CONFLICT DO NOTHING`)
      .bind(login, githubId)
      .run()
    return this.findRosterUser(githubId, login)
  }

  async setExtensionVersion(userId: number, version: string): Promise<void> {
    await this.db.prepare('UPDATE users SET extension_version = ? WHERE id = ?').bind(version, userId).run()
  }

  async touchUser(userId: number): Promise<void> {
    await this.db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").bind(userId).run()
  }

  async acceptDisclosure(userId: number): Promise<void> {
    await this.db
      .prepare("UPDATE users SET disclosure_accepted_at = COALESCE(disclosure_accepted_at, datetime('now')) WHERE id = ?")
      .bind(userId)
      .run()
  }

  async addUser(login: string, role: Role, label: string | null): Promise<User> {
    await this.db.prepare('INSERT INTO users (github_login, role, label) VALUES (?, ?, ?)').bind(login, role, label).run()
    return (await this.findUserByLogin(login))!
  }

  async updateUser(
    userId: number,
    changes: { active?: boolean; role?: Role; label?: string | null; daily_limit_usd?: number | null },
  ): Promise<void> {
    const sets: string[] = []
    const values: unknown[] = []
    if (changes.active !== undefined) {
      sets.push('active = ?')
      values.push(changes.active ? 1 : 0)
    }
    if (changes.role !== undefined) {
      sets.push('role = ?')
      values.push(changes.role)
    }
    if (changes.label !== undefined) {
      sets.push('label = ?')
      values.push(changes.label)
    }
    if (changes.daily_limit_usd !== undefined) {
      sets.push('daily_limit_usd = ?')
      values.push(changes.daily_limit_usd)
    }
    if (sets.length === 0) {
      return
    }
    await this.db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...values, userId).run()
    if (changes.active === false) {
      await this.db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run()
    }
  }

  /** The roster with this week's activity, for the dashboard. */
  async rosterSummary(dayStart: string): Promise<Record<string, unknown>[]> {
    const { results } = await this.db
      .prepare(
        `SELECT u.id, u.github_login, u.role, u.active, u.label, u.daily_limit_usd, u.disclosure_accepted_at,
                u.created_at, u.last_seen_at, u.via_org, u.extension_version,
                (SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE user_id = u.id AND created_at >= ?1) AS cost_today,
                (SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE user_id = u.id AND created_at >= datetime('now', '-7 days')) AS cost_week,
                (SELECT COUNT(*) FROM conversations WHERE user_id = u.id AND updated_at >= datetime('now', '-7 days')) AS conversations_week,
                (SELECT COUNT(*) FROM flags WHERE user_id = u.id AND status = 'open') AS open_flags
           FROM users u
          ORDER BY u.active DESC, u.role DESC, u.github_login`,
      )
      .bind(dayStart)
      .all()
    return results
  }

  // ---- Sessions ----

  async createSession(userId: number, kind: SessionKind, tokenHash: string, days: number, label: string | null = null): Promise<string> {
    const row = await this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, kind, label, expires_at)
         VALUES (?, ?, ?, ?, datetime('now', ?)) RETURNING expires_at`,
      )
      .bind(tokenHash, userId, kind, label, `+${days} days`)
      .first<{ expires_at: string }>()
    return row!.expires_at
  }

  findSession(tokenHash: string): Promise<(User & { session_id: number; kind: SessionKind }) | null> {
    return this.db
      .prepare(
        `SELECT u.*, s.id AS session_id, s.kind FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.active = 1`,
      )
      .bind(tokenHash)
      .first()
  }

  async deleteSession(sessionId: number): Promise<void> {
    await this.db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run()
  }

  async listApiTokens(userId: number): Promise<Record<string, unknown>[]> {
    const { results } = await this.db
      .prepare("SELECT id, label, created_at, expires_at FROM sessions WHERE user_id = ? AND kind = 'api' ORDER BY created_at DESC")
      .bind(userId)
      .all()
    return results
  }

  async deleteApiToken(userId: number, tokenId: number): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM sessions WHERE id = ? AND user_id = ? AND kind = 'api'")
      .bind(tokenId, userId)
      .run()
    return result.meta.changes > 0
  }

  async createLoginCode(userId: number, codeHash: string): Promise<void> {
    await this.db
      .prepare("INSERT INTO login_codes (code_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+2 minutes'))")
      .bind(codeHash, userId)
      .run()
  }

  /** Uses up a one-time dashboard code. Returns the user it was for, if it was valid. */
  async takeLoginCode(codeHash: string): Promise<number | null> {
    const row = await this.db
      .prepare("DELETE FROM login_codes WHERE code_hash = ? AND expires_at > datetime('now') RETURNING user_id")
      .bind(codeHash)
      .first<{ user_id: number }>()
    return row?.user_id ?? null
  }

  // ---- Conversations and messages ----

  async createConversation(id: string, userId: number, workspace: string | null, pinned: PinnedSettings): Promise<void> {
    await this.db
      .prepare('INSERT INTO conversations (id, user_id, workspace, prompt_hash, model, effort) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, userId, workspace, pinned.promptHash, pinned.model, pinned.effort)
      .run()
  }

  /** Stores a system prompt and tool list, once per distinct version. */
  async savePromptVersion(hash: string, system: string, toolsJson: string): Promise<void> {
    await this.db
      .prepare('INSERT OR IGNORE INTO prompt_versions (hash, system, tools_json) VALUES (?, ?, ?)')
      .bind(hash, system, toolsJson)
      .run()
  }

  getPromptVersion(hash: string): Promise<{ system: string; tools_json: string } | null> {
    return this.db.prepare('SELECT system, tools_json FROM prompt_versions WHERE hash = ?').bind(hash).first()
  }

  /** Pins settings on a conversation that has none yet (one from before prompt pinning). */
  async pinConversation(id: string, pinned: PinnedSettings): Promise<void> {
    await this.db
      .prepare('UPDATE conversations SET prompt_hash = ?, model = ?, effort = ? WHERE id = ? AND prompt_hash IS NULL')
      .bind(pinned.promptHash, pinned.model, pinned.effort, id)
      .run()
  }

  getConversation(id: string): Promise<Conversation | null> {
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first<Conversation>()
  }

  async listConversations(userId: number, limit: number): Promise<Record<string, unknown>[]> {
    const { results } = await this.db
      .prepare('SELECT id, title, created_at, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
      .bind(userId, limit)
      .all()
    return results
  }

  /** Marks a conversation busy for up to 10 minutes. False if another turn already holds it. */
  async lockConversation(id: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE conversations SET busy_until = datetime('now', '+10 minutes')
          WHERE id = ? AND (busy_until IS NULL OR busy_until < datetime('now'))`,
      )
      .bind(id)
      .run()
    return result.meta.changes > 0
  }

  async unlockConversation(id: string): Promise<void> {
    await this.db.prepare('UPDATE conversations SET busy_until = NULL WHERE id = ?').bind(id).run()
  }

  async setPending(id: string, pending: unknown | null): Promise<void> {
    await this.db
      .prepare('UPDATE conversations SET pending_json = ? WHERE id = ?')
      .bind(pending === null ? null : JSON.stringify(pending), id)
      .run()
  }

  async noteContextSize(id: string, tokens: number): Promise<void> {
    await this.db.prepare('UPDATE conversations SET last_input_tokens = ? WHERE id = ?').bind(tokens, id).run()
  }

  async setTitleIfEmpty(id: string, title: string): Promise<void> {
    await this.db.prepare('UPDATE conversations SET title = COALESCE(title, ?) WHERE id = ?').bind(title, id).run()
  }

  async appendMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    kind: MessageKind,
    content: unknown,
    displayText: string | null,
  ): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO messages (conversation_id, seq, role, kind, content_json, display_text)
         VALUES (?1, (SELECT COALESCE(MAX(seq), 0) + 1 FROM messages WHERE conversation_id = ?1), ?2, ?3, ?4, ?5)
         RETURNING id`,
      )
      .bind(conversationId, role, kind, JSON.stringify(content), displayText)
      .first<{ id: number }>()
    await this.db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").bind(conversationId).run()
    return row!.id
  }

  /** Every message the model should see, in order. Blocked and dropped messages are left out. */
  async modelHistory(conversationId: string): Promise<{ role: 'user' | 'assistant'; content: unknown }[]> {
    const { results } = await this.db
      .prepare(
        "SELECT role, content_json FROM messages WHERE conversation_id = ? AND kind NOT IN ('blocked', 'dropped') ORDER BY seq",
      )
      .bind(conversationId)
      .all<{ role: 'user' | 'assistant'; content_json: string }>()
    return results.map(row => ({ role: row.role, content: JSON.parse(row.content_json) }))
  }

  async messages(conversationId: string): Promise<MessageRow[]> {
    const { results } = await this.db
      .prepare('SELECT id, seq, role, kind, content_json, display_text, created_at FROM messages WHERE conversation_id = ? ORDER BY seq')
      .bind(conversationId)
      .all<MessageRow>()
    return results
  }

  /** The mentor's latest reply text, which gives the safety screen context for short answers like "yes". */
  async lastReply(conversationId: string): Promise<string | undefined> {
    const row = await this.db
      .prepare(
        `SELECT display_text FROM messages WHERE conversation_id = ? AND role = 'assistant' AND display_text IS NOT NULL
          ORDER BY seq DESC LIMIT 1`,
      )
      .bind(conversationId)
      .first<{ display_text: string }>()
    return row?.display_text
  }

  async countStudentMessages(conversationId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND kind IN ('student', 'blocked')")
      .bind(conversationId)
      .first<{ n: number }>()
    return row?.n ?? 0
  }

  // ---- Usage ----

  async recordUsage(userId: number, conversationId: string | null, purpose: string, totals: UsageTotals): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO usage (user_id, conversation_id, purpose, model, input_tokens, output_tokens, cache_read_tokens,
                            cache_write_tokens, web_searches, cost_usd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        userId,
        conversationId,
        purpose,
        totals.model,
        totals.inputTokens,
        totals.outputTokens,
        totals.cacheReadTokens,
        totals.cacheWriteTokens,
        totals.webSearches,
        totals.costUsd,
      )
      .run()
  }

  /** What a student has spent since dayStart, the start of today in the team's time zone. */
  async costToday(userId: number, dayStart: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS cost FROM usage WHERE user_id = ? AND created_at >= ?')
      .bind(userId, dayStart)
      .first<{ cost: number }>()
    return row?.cost ?? 0
  }

  /** What the team has spent since monthStart, the start of this month in the team's time zone. */
  async costThisMonth(monthStart: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS cost FROM usage WHERE created_at >= ?')
      .bind(monthStart)
      .first<{ cost: number }>()
    return row?.cost ?? 0
  }

  // ---- Flags ----

  async addFlag(flag: NewFlag): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO flags (user_id, conversation_id, message_id, source, category, severity, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(
        flag.userId,
        flag.conversationId ?? null,
        flag.messageId ?? null,
        flag.source,
        flag.category,
        flag.severity,
        flag.detail ?? null,
      )
      .first<{ id: number }>()
    return row!.id
  }

  // ---- Dashboard settings ----

  async getSettings(): Promise<Record<string, string>> {
    const { results } = await this.db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>()
    return Object.fromEntries(results.map(row => [row.key, row.value]))
  }

  /** The saved settings with who changed each one last, for the dashboard. */
  async settingDetails(): Promise<{ key: string; value: string; updated_at: string; updated_by: string | null }[]> {
    const { results } = await this.db
      .prepare('SELECT s.key, s.value, s.updated_at, u.github_login AS updated_by FROM settings s LEFT JOIN users u ON u.id = s.updated_by')
      .all<{ key: string; value: string; updated_at: string; updated_by: string | null }>()
    return results
  }

  /** Saves a setting, or with value null goes back to the wrangler.jsonc default, and records the change. */
  async setSetting(key: string, value: string | null, userId: number): Promise<void> {
    const write =
      value === null
        ? this.db.prepare('DELETE FROM settings WHERE key = ?').bind(key)
        : this.db
            .prepare(
              `INSERT INTO settings (key, value, updated_by) VALUES (?, ?, ?)
               ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`,
            )
            .bind(key, value, userId)
    await this.db.batch([write, this.db.prepare('INSERT INTO setting_changes (key, value, user_id) VALUES (?, ?, ?)').bind(key, value, userId)])
  }

  async settingHistory(limit: number): Promise<Record<string, unknown>[]> {
    const { results } = await this.db
      .prepare(
        `SELECT c.key, c.value, c.created_at, u.github_login AS changed_by
           FROM setting_changes c LEFT JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT ?`,
      )
      .bind(limit)
      .all()
    return results
  }

  // ---- Work plans ----

  /** Every plan, active ones first, for the dashboard. */
  async listPlans(): Promise<(Plan & { updated_by: string | null })[]> {
    const { results } = await this.db
      .prepare(
        `SELECT p.id, p.title, p.workspace, p.content, p.active, p.created_at, p.updated_at, u.github_login AS updated_by
           FROM plans p LEFT JOIN users u ON u.id = p.updated_by ORDER BY p.active DESC, p.id DESC`,
      )
      .all<Plan & { updated_by: string | null }>()
    return results
  }

  async activePlans(): Promise<Plan[]> {
    const { results } = await this.db
      .prepare('SELECT id, title, workspace, content, active, created_at, updated_at FROM plans WHERE active = 1 ORDER BY id')
      .all<Plan>()
    return results
  }

  getPlan(id: number): Promise<Plan | null> {
    return this.db
      .prepare('SELECT id, title, workspace, content, active, created_at, updated_at FROM plans WHERE id = ?')
      .bind(id)
      .first<Plan>()
  }

  async addPlan(fields: PlanFields, userId: number): Promise<number> {
    const row = await this.db
      .prepare('INSERT INTO plans (title, workspace, content, active, updated_by) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(fields.title, fields.workspace, fields.content, fields.active ? 1 : 0, userId)
      .first<{ id: number }>()
    return row!.id
  }

  async updatePlan(id: number, fields: PlanFields, userId: number): Promise<void> {
    await this.db
      .prepare("UPDATE plans SET title = ?, workspace = ?, content = ?, active = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(fields.title, fields.workspace, fields.content, fields.active ? 1 : 0, userId, id)
      .run()
  }

  async deletePlan(id: number): Promise<boolean> {
    const result = await this.db.prepare('DELETE FROM plans WHERE id = ?').bind(id).run()
    return result.meta.changes > 0
  }

  // ---- Notes ----

  async getNotes(userId: number): Promise<string | null> {
    const row = await this.db.prepare('SELECT content FROM notes WHERE user_id = ?').bind(userId).first<{ content: string }>()
    return row?.content ?? null
  }

  async saveNotes(userId: number, content: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO notes (user_id, content) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET content = excluded.content, updated_at = datetime('now')`,
      )
      .bind(userId, content)
      .run()
  }

  // ---- Retention ----

  /** Deletes conversations older than the retention period, resolved flags about them, and expired sign-ins. */
  async applyRetention(days: number): Promise<void> {
    const cutoff = `-${days} days`
    await this.db.batch([
      this.db
        .prepare(
          `DELETE FROM messages WHERE conversation_id IN
             (SELECT id FROM conversations WHERE updated_at < datetime('now', ?))`,
        )
        .bind(cutoff),
      this.db.prepare("DELETE FROM flags WHERE status = 'resolved' AND created_at < datetime('now', ?)").bind(cutoff),
      this.db.prepare("DELETE FROM conversations WHERE updated_at < datetime('now', ?)").bind(cutoff),
      // Prompt versions no conversation uses anymore. A day's grace covers one saved for a conversation being created.
      this.db.prepare(
        `DELETE FROM prompt_versions WHERE created_at < datetime('now', '-1 day')
           AND hash NOT IN (SELECT prompt_hash FROM conversations WHERE prompt_hash IS NOT NULL)`,
      ),
      this.db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
      this.db.prepare("DELETE FROM login_codes WHERE expires_at < datetime('now')"),
    ])
  }
}
