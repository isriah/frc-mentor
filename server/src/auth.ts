import { Db, type SessionKind, type User } from './db'
import { config, type Env } from './env'
import { HttpError, json, readJson } from './http'

export const DASHBOARD_COOKIE = 'fm_session'
const EXTENSION_SESSION_DAYS = 30
// People who got in through the GitHub org sign in again every day, which checks they're still members.
// The extension does that quietly with the GitHub sign-in VS Code already holds.
const ORG_SESSION_DAYS = 1
const DASHBOARD_SESSION_DAYS = 1
export const API_TOKEN_DAYS = 90
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

export type AuthedUser = User & { session_id: number; kind: SessionKind }

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function cookieValue(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) {
      return rest.join('=')
    }
  }
  return undefined
}

/**
 * The signed-in user for a request, or null. The extension and report tokens come in an
 * Authorization header; the dashboard uses an HttpOnly cookie.
 */
export async function authenticate(request: Request, db: Db, kinds: readonly SessionKind[]): Promise<AuthedUser | null> {
  const header = request.headers.get('authorization') ?? ''
  const bearer = /^Bearer\s+(\S+)$/i.exec(header)?.[1]
  const token = bearer ?? (kinds.includes('dashboard') ? cookieValue(request, DASHBOARD_COOKIE) : undefined)
  if (!token) {
    return null
  }
  const session = await db.findSession(await sha256(token))
  if (!session || !kinds.includes(session.kind)) {
    return null
  }
  // The extension sends its version on every request; save it when it changes, for the roster.
  const version = request.headers.get('x-frc-mentor-version') ?? ''
  if (session.kind === 'extension' && VERSION.test(version) && version !== session.extension_version) {
    await db.setExtensionVersion(session.id, version)
    session.extension_version = version
  }
  return session
}

export function publicUser(user: User) {
  return { login: user.github_login, role: user.role, disclosureAccepted: user.disclosure_accepted_at !== null }
}

async function issueExtensionSession(db: Db, user: User, days = EXTENSION_SESSION_DAYS): Promise<Response> {
  const token = randomToken()
  const expiresAt = await db.createSession(user.id, 'extension', await sha256(token), days)
  await db.touchUser(user.id)
  return json({ token, expiresAt, user: publicUser(user) })
}

function notOnRoster(login: string): HttpError {
  return new HttpError(
    403,
    'not_on_roster',
    `GitHub account "${login}" isn't on the FRC Mentor roster. Ask a team mentor to add it in the mentor dashboard.`,
  )
}

function notInOrg(login: string, org: string): HttpError {
  return new HttpError(
    403,
    'not_in_org',
    `GitHub account "${login}" isn't a member of the ${org} GitHub organization. Ask a team mentor to invite you, or to add you in the mentor dashboard.`,
  )
}

function turnedOff(login: string): HttpError {
  return new HttpError(403, 'turned_off', `A team mentor has turned off FRC Mentor for "${login}". Ask them if you think that's a mistake.`)
}

/** Whether the person behind a GitHub token is an active member of the org. Needs the read:org scope. */
async function isOrgMember(apiUrl: string, githubToken: string, org: string): Promise<boolean> {
  const response = await fetch(`${apiUrl}/user/memberships/orgs/${encodeURIComponent(org)}`, {
    headers: { authorization: `Bearer ${githubToken}`, accept: 'application/vnd.github+json', 'user-agent': 'frc-mentor-server' },
  })
  if (response.status === 404) {
    return false
  }
  if (response.status === 401 || response.status === 403) {
    // A sign-in from before read:org was requested, or an org that hasn't approved VS Code's GitHub sign-in.
    throw new HttpError(
      403,
      'org_check_failed',
      `GitHub wouldn't confirm your ${org} membership. Sign out of FRC Mentor and sign in again, and allow access to your organizations. If that doesn't help, ask a team mentor: the ${org} org may need to approve VS Code's GitHub sign-in.`,
    )
  }
  if (!response.ok) {
    throw new HttpError(502, 'github_unavailable', `Couldn't reach GitHub to check your ${org} membership (status ${response.status}).`)
  }
  const membership = (await response.json()) as { state?: unknown }
  return membership.state === 'active'
}

/** POST /api/auth/github: trades the GitHub token VS Code holds for an FRC Mentor session. */
export async function signInWithGithub(request: Request, env: Env, db: Db): Promise<Response> {
  const body = await readJson<{ githubToken?: unknown }>(request)
  if (typeof body.githubToken !== 'string' || body.githubToken === '') {
    throw new HttpError(400, 'missing_token', 'Sign in with GitHub first.')
  }
  const settings = config(env)
  const response = await fetch(`${settings.githubApiUrl}/user`, {
    headers: {
      authorization: `Bearer ${body.githubToken}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'frc-mentor-server',
    },
  })
  if (response.status === 401) {
    throw new HttpError(401, 'github_rejected', 'GitHub says that sign-in has expired. Sign in again.')
  }
  if (!response.ok) {
    throw new HttpError(502, 'github_unavailable', `Couldn't reach GitHub to check the sign-in (status ${response.status}).`)
  }
  const github = (await response.json()) as { id?: unknown; login?: unknown }
  if (typeof github.id !== 'number' || typeof github.login !== 'string') {
    throw new HttpError(502, 'github_unavailable', 'GitHub returned an unexpected answer.')
  }

  let user: User | null
  let days = EXTENSION_SESSION_DAYS
  if (settings.mentorLogins.has(github.login.toLowerCase())) {
    user = await db.ensureMentor(github.id, github.login)
  } else {
    user = await db.findRosterUser(github.id, github.login)
    if (user && !user.active) {
      throw turnedOff(github.login)
    }
    // People a mentor added stay in regardless of the org. Everyone else needs current membership.
    if (settings.githubOrg && (!user || user.via_org)) {
      if (!(await isOrgMember(settings.githubApiUrl, body.githubToken, settings.githubOrg))) {
        throw notInOrg(github.login, settings.githubOrg)
      }
      user ??= await db.addOrgMember(github.id, github.login)
      days = ORG_SESSION_DAYS
    }
  }
  if (!user || !user.active) {
    throw notOnRoster(github.login)
  }
  if (user.github_id !== github.id || user.github_login !== github.login) {
    await db.linkGithub(user.id, github.id, github.login)
    user = (await db.getUser(user.id))!
  }
  return issueExtensionSession(db, user, days)
}

/** POST /api/auth/dev: signs in a roster user by name. Development only, on localhost only. */
export async function devSignIn(request: Request, env: Env, db: Db): Promise<Response> {
  const host = new URL(request.url).hostname
  if (env.DEV_LOGIN_ENABLED !== 'true' || !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new HttpError(404, 'not_found', 'Not found.')
  }
  const body = await readJson<{ login?: unknown }>(request)
  const login = typeof body.login === 'string' ? body.login.trim() : ''
  let user = login ? await db.findUserByLogin(login) : null
  if (!user && config(env).mentorLogins.has(login.toLowerCase())) {
    user = await db.ensureMentor(null, login)
  }
  if (!user || !user.active) {
    throw notOnRoster(login)
  }
  return issueExtensionSession(db, user)
}

/** POST /api/auth/dashboard-link: a one-time link that opens the dashboard in the mentor's browser. */
export async function dashboardLink(request: Request, db: Db, user: AuthedUser): Promise<Response> {
  if (user.role !== 'mentor') {
    throw new HttpError(403, 'mentors_only', 'Only mentors can open the dashboard.')
  }
  const code = randomToken()
  await db.createLoginCode(user.id, await sha256(code))
  const url = new URL('/admin/login', request.url)
  url.searchParams.set('code', code)
  return json({ url: url.toString() })
}

/** GET /admin/login?code=...: exchanges a one-time code for a dashboard cookie. */
export async function dashboardLogin(request: Request, db: Db): Promise<Response> {
  const url = new URL(request.url)
  const code = url.searchParams.get('code') ?? ''
  const userId = code ? await db.takeLoginCode(await sha256(code)) : null
  const user = userId === null ? null : await db.getUser(userId)
  if (!user || !user.active || user.role !== 'mentor') {
    return new Response('That dashboard link has expired. Open the dashboard again from VS Code.', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }
  const token = randomToken()
  await db.createSession(user.id, 'dashboard', await sha256(token), DASHBOARD_SESSION_DAYS)
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return new Response(null, {
    status: 303,
    headers: {
      location: '/admin',
      'set-cookie': `${DASHBOARD_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DASHBOARD_SESSION_DAYS * 86_400}${secure}`,
      'cache-control': 'no-store',
    },
  })
}
