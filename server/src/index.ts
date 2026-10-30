import { handleAdmin } from './admin'
import { authenticate, dashboardLink, dashboardLogin, DASHBOARD_COOKIE, devSignIn, publicUser, signInWithGithub, type AuthedUser } from './auth'
import { createConversation, getTranscript, handleTurn } from './chat'
import { Db } from './db'
import { config, type Env } from './env'
import { errorResponse, HttpError, json } from './http'
import { DASHBOARD_HTML, PLUGIN_VERSION, PRIVACY_NOTICE } from './prompt'

const SIGNED_OUT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FRC Mentor dashboard</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 16px;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}code{font-size:.9em}</style></head>
<body><h1>FRC Mentor dashboard</h1><p>Open the dashboard from VS Code: run <code>FRC Mentor: Open mentor dashboard</code> from the Command Palette while signed in as a mentor.</p></body></html>`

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
      const settings = config(env)
      return json({
        user: publicUser(user),
        costTodayUsd: await db.costToday(user.id),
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
