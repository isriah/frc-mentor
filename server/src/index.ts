import { handleAdmin } from './admin'
import { authenticate, dashboardLink, dashboardLogin, DASHBOARD_COOKIE, devSignIn, publicUser, signInWithGithub, type AuthedUser } from './auth'
import { createConversation, getTranscript, handleTurn } from './chat'
import { Db } from './db'
import { config, type Env } from './env'
import { errorResponse, HttpError, json } from './http'
import { DASHBOARD_HTML, PLUGIN_VERSION, PRIVACY_NOTICE } from './prompt'
import { liveConfig } from './settings'
import { startOfToday } from './time'

const SIGNED_OUT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FRC Mentor dashboard</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 16px;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}code{font-size:.9em}</style></head>
<body><h1>FRC Mentor dashboard</h1><p>Open the dashboard from VS Code: run <code>FRC Mentor: Open mentor dashboard</code> from the Command Palette while signed in as a mentor.</p></body></html>`

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The page mentors send students: download the extension, install it, point it here, sign in. */
async function installPage(env: Env, url: URL): Promise<Response> {
  const latest = await env.ASSETS?.fetch(new URL('/extension/latest.json', url.origin))
  const version = latest?.ok ? ((await latest.json()) as { version?: string }).version : undefined
  const settings = config(env)
  const setting = escapeHtml(`"frcMentor.serverUrl": "${url.origin}"`)
  const who = settings.githubOrg
    ? `a member of the <strong>${escapeHtml(settings.githubOrg)}</strong> GitHub organization, or added by a team mentor`
    : 'on the roster (ask a team mentor to add your GitHub username)'
  const download = version
    ? `<a class="button" href="/extension/frc-mentor.vsix" download="frc-mentor-${escapeHtml(version)}.vsix">Download FRC Mentor ${escapeHtml(version)}</a>`
    : '<p><strong>The extension isn\'t published on this server yet.</strong> A mentor needs to run <code>npm run deploy</code>.</p>'
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Install FRC Mentor</title><style>
:root{color-scheme:light dark;--ink:#1f2328;--ink-2:#59636e;--bg:#fff;--card:#f6f8fa;--accent:#0969da}
@media (prefers-color-scheme:dark){:root{--ink:#e6edf3;--ink-2:#9198a1;--bg:#0d1117;--card:#161b22;--accent:#4493f8}}
body{font:16px/1.55 system-ui,sans-serif;max-width:40rem;margin:8vh auto;padding:0 16px;color:var(--ink);background:var(--bg)}
h1{font-size:1.6em;margin-bottom:.2em}.sub{color:var(--ink-2);margin-top:0}
.button{display:inline-block;background:var(--accent);color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;margin:8px 0 16px}
ol li{margin:10px 0}code{background:var(--card);padding:1px 5px;border-radius:4px;font-size:.92em;overflow-wrap:anywhere}
.note{background:var(--card);padding:10px 14px;border-radius:6px;color:var(--ink-2);font-size:.95em}
</style></head><body>
<h1>FRC Mentor</h1><p class="sub">The team's AI programming mentor, inside WPILib VS Code.</p>
${download}
<ol>
<li>Open WPILib VS Code. In the Extensions view (<code>Ctrl+Shift+X</code>), open the <code>...</code> menu, choose <strong>Install from VSIX...</strong>, and pick the file you downloaded.</li>
<li>Press <code>Ctrl+Shift+P</code>, run <strong>Preferences: Open User Settings (JSON)</strong>, and add this line inside the braces:<br><code>${setting}</code></li>
<li>Click the <strong>FRC Mentor</strong> icon in the left-hand bar (a speech bubble with a robot face), choose <strong>Sign in with GitHub</strong>, and allow access when GitHub asks. You need to be ${who}.</li>
</ol>
<p class="note">You only do this once. After that, FRC Mentor updates itself and asks you to reload VS Code when a new version is ready. <a href="/privacy">Privacy notice</a></p>
</body></html>`
  return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}

function requireUser(user: AuthedUser | null): AuthedUser {
  if (!user) {
    throw new HttpError(401, 'signed_out', 'Sign in again.')
  }
  return user
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const method = request.method
  const db = new Db(env.DB)
  let match: RegExpExecArray | null

  if (path === '/' && method === 'GET') {
    return new Response(`FRC Mentor server (mentor ${PLUGIN_VERSION}). Privacy notice: ${url.origin}/privacy\n`, {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }
  if (path === '/privacy' && method === 'GET') {
    return new Response(PRIVACY_NOTICE, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  if (path === '/install' && method === 'GET') {
    return installPage(env, url)
  }

  // ---- Extension API ----
  if (path === '/api/auth/github' && method === 'POST') {
    return signInWithGithub(request, env, db)
  }
  if (path === '/api/auth/dev' && method === 'POST') {
    return devSignIn(request, env, db)
  }
  if (path.startsWith('/api/')) {
    const user = requireUser(await authenticate(request, db, ['extension']))
    if (path === '/api/me' && method === 'GET') {
      const settings = await liveConfig(env, db)
      return json({
        user: publicUser(user),
        costTodayUsd: await db.costToday(user.id, startOfToday(settings.timeZone)),
        dailyLimitUsd: user.daily_limit_usd ?? settings.dailyLimitUsd,
      })
    }
    if (path === '/api/disclosure' && method === 'POST') {
      await db.acceptDisclosure(user.id)
      return json({ accepted: true })
    }
    if (path === '/api/auth/sign-out' && method === 'POST') {
      await db.deleteSession(user.session_id)
      return json({ signedOut: true })
    }
    if (path === '/api/auth/dashboard-link' && method === 'POST') {
      return dashboardLink(request, db, user)
    }
    if (path === '/api/conversations' && method === 'GET') {
      return json(await db.listConversations(user.id, 30))
    }
    if (path === '/api/conversations' && method === 'POST') {
      return createConversation(request, env, db, user)
    }
    if ((match = /^\/api\/conversations\/([\w-]+)$/.exec(path)) && method === 'GET') {
      return getTranscript(db, user, match[1]!)
    }
    if ((match = /^\/api\/conversations\/([\w-]+)\/turn$/.exec(path)) && method === 'POST') {
      if (!user.disclosure_accepted_at) {
        throw new HttpError(403, 'disclosure', 'Read and accept the notice about how FRC Mentor works first.')
      }
      return handleTurn(request, env, ctx, db, user, match[1]!)
    }
    throw new HttpError(404, 'not_found', 'Not found.')
  }

  // ---- Mentor dashboard ----
  if (path === '/admin/login' && method === 'GET') {
    return dashboardLogin(request, db)
  }
  if (path === '/admin' && method === 'GET') {
    const user = await authenticate(request, db, ['dashboard'])
    const page = user?.role === 'mentor' ? DASHBOARD_HTML : SIGNED_OUT_PAGE
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    })
  }
  if (path === '/admin/logout' && method === 'POST') {
    const user = await authenticate(request, db, ['dashboard'])
    if (user) {
      await db.deleteSession(user.session_id)
    }
    return json({ signedOut: true }, 200, { 'set-cookie': `${DASHBOARD_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` })
  }
  if (path.startsWith('/admin/api/')) {
    const user = requireUser(await authenticate(request, db, ['dashboard', 'api']))
    if (user.role !== 'mentor') {
      throw new HttpError(403, 'mentors_only', 'Only mentors can use this.')
    }
    return handleAdmin(request, env, db, user, path.slice('/admin/api'.length))
  }

  throw new HttpError(404, 'not_found', 'Not found.')
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    try {
      return await route(request, env, ctx)
    } catch (error) {
      if (error instanceof HttpError) {
        return errorResponse(error)
      }
      console.error('request failed', error)
      return errorResponse(new HttpError(500, 'server_error', 'Something went wrong on the server.'))
    }
  },

  async scheduled(_controller, env): Promise<void> {
    await new Db(env.DB).applyRetention(config(env).retentionDays)
  },
} satisfies ExportedHandler<Env>
