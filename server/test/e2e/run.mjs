// End-to-end test: runs the real Worker locally (wrangler dev + local D1) against fake Claude and
// GitHub services, then walks through what a mentor and a student do. No API key, no cost.
//   npm run e2e               run the checks
//   npm run e2e -- --keep     then leave the server running and print a dashboard link to look around
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ORG, ORG_MEMBERS, startMockServices } from './mock-services.mjs'

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const stateDir = join(serverDir, '.wrangler', 'e2e')
const WORKER_PORT = 8797
const MOCK_PORT = 8798
const BASE = `http://127.0.0.1:${WORKER_PORT}`

const results = []
function check(name, condition, detail = '') {
  results.push({ name, ok: !!condition })
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${!condition && detail ? `\n      ${detail}` : ''}`)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function call(path, { token, cookie, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(BASE + path, {
    method,
    redirect: 'manual',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let json
  try { json = JSON.parse(text) } catch { json = undefined }
  return { status: response.status, json, text, headers: response.headers }
}

async function turn(token, conversationId, body) {
  const response = await call(`/api/conversations/${conversationId}/turn`, { token, method: 'POST', body })
  if (response.status !== 200) return { status: response.status, json: response.json, events: [] }
  return { status: 200, events: response.text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) }
}

// Runs wrangler's own script with node directly: no shell, so paths with spaces stay intact.
const WRANGLER = join(serverDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

function wrangler(args) {
  return spawn(process.execPath, [WRANGLER, ...args], { cwd: serverDir })
}

async function main() {
  rmSync(stateDir, { recursive: true, force: true })
  mkdirSync(stateDir, { recursive: true })
  const envFile = join(stateDir, 'e2e.env')
  writeFileSync(envFile, [
    'ANTHROPIC_API_KEY=test-key',
    `ANTHROPIC_BASE_URL=http://127.0.0.1:${MOCK_PORT}`,
    `GITHUB_API_URL=http://127.0.0.1:${MOCK_PORT}/github`,
    'MENTOR_GITHUB_LOGINS=mentor-one',
    `GITHUB_ORG=${ORG}`,
    // Fixed here, so the time zone check passes whatever team.json says.
    'TIME_ZONE=America/New_York',
    'DEV_LOGIN_ENABLED=true',
  ].join('\n'))

  const migrate = spawnSync(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'frc-mentor', '--local', '--persist-to', stateDir], {
    cwd: serverDir, encoding: 'utf8', input: 'y\n', env: { ...process.env, CI: 'true' },
  })
  check('migrations apply to a fresh local database', migrate.status === 0, migrate.stderr || migrate.stdout)

  const { server: mock, requests } = await startMockServices(MOCK_PORT)
  const dev = wrangler(['dev', '--local', '--port', String(WORKER_PORT), '--ip', '127.0.0.1', '--persist-to', stateDir,
    '--env-file', envFile, '--show-interactive-dev-session=false'])
  let devLog = ''
  dev.stdout.on('data', chunk => { devLog += chunk })
  dev.stderr.on('data', chunk => { devLog += chunk })

  try {
    let up = false
    for (let i = 0; i < 90 && !up; i++) {
      await sleep(1000)
      up = await fetch(`${BASE}/`).then(r => r.ok, () => false)
    }
    if (!up) throw new Error(`wrangler dev didn't start:\n${devLog}`)

    // ---- Sign-in and roster ----
    const stranger = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-stranger' } })
    check('someone not on the roster or in the org is turned away', stranger.status === 403 && stranger.json?.error === 'not_in_org')

    const studentEarly = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-student' } })
    check('a student outside the org is turned away before a mentor adds them', studentEarly.status === 403)

    const orgSignIn = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-org-member' } })
    const orgHours = (new Date(`${orgSignIn.json?.expiresAt}Z`) - Date.now()) / 3_600_000
    check('an org member signs in as a student without being added', orgSignIn.status === 200 && orgSignIn.json?.user?.role === 'student')
    check("an org member's sign-in lasts a day, so membership is checked daily", orgHours > 23 && orgHours <= 24, `expiresAt ${orgSignIn.json?.expiresAt}`)
    const orgToken = orgSignIn.json?.token

    const install = await call('/install')
    check('the install page names the org and this server', install.status === 200 && install.text.includes(ORG) && install.text.includes(`&quot;frcMentor.serverUrl&quot;: &quot;${BASE}&quot;`))

    const mentorSignIn = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-mentor' } })
    check('a mentor listed in MENTOR_GITHUB_LOGINS signs in', mentorSignIn.status === 200 && mentorSignIn.json?.user?.role === 'mentor')
    const mentorToken = mentorSignIn.json?.token

    const link = await call('/api/auth/dashboard-link', { token: mentorToken, method: 'POST', body: {} })
    check('a mentor gets a one-time dashboard link', link.status === 200 && link.json?.url?.includes('/admin/login?code='))
    const login = await call(new URL(link.json.url).pathname + new URL(link.json.url).search)
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
    check('the link sets an HttpOnly dashboard cookie', login.status === 303 && cookie.startsWith('fm_session=') && /HttpOnly/i.test(login.headers.get('set-cookie') ?? ''))
    const reused = await call(new URL(link.json.url).pathname + new URL(link.json.url).search)
    check('the dashboard link works only once', reused.status === 403)
    const page = await call('/admin', { cookie })
    check('the dashboard page loads for the mentor', page.status === 200 && page.text.includes('FRC Mentor dashboard') && page.text.includes('renderOverview'))
    let scriptError = ''
    try { new Function(/<script>([\s\S]*)<\/script>/.exec(page.text)?.[1] ?? '') } catch (error) { scriptError = error.message }
    check("the dashboard's script has no syntax errors", scriptError === '', scriptError)
    const anonymousPage = await call('/admin')
    check('the dashboard page shows no data without a sign-in', anonymousPage.status === 200 && !anonymousPage.text.includes('renderOverview'))

    const noHeader = await call('/admin/api/users', { cookie, method: 'POST', body: { login: 'student-one' } })
    check('admin changes need the anti-forgery header', noHeader.status === 403)
    const added = await call('/admin/api/users', { cookie, method: 'POST', body: { login: 'student-one', label: 'programming, 1st year' }, headers: { 'x-frc-mentor': '1' } })
    check('a mentor adds a student to the roster', added.status === 201)

    const studentSignIn = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-student' } })
    check('the student signs in with GitHub', studentSignIn.status === 200 && studentSignIn.json?.user?.role === 'student')
    const studentToken = studentSignIn.json?.token
    const studentAdmin = await call('/admin/api/overview', { token: studentToken })
    check("a student's token can't use the mentor API", studentAdmin.status === 401 || studentAdmin.status === 403)

    // ---- A conversation ----
    const conversation = await call('/api/conversations', { token: studentToken, method: 'POST', body: { workspace: '321-Rebuilt-2026' } })
    const conversationId = conversation.json?.id
    const beforeDisclosure = await turn(studentToken, conversationId, { message: 'hi' })
    check('nothing is sent before the student accepts the notice', beforeDisclosure.status === 403)
    await call('/api/disclosure', { token: studentToken, method: 'POST', body: {} })

    const first = await turn(studentToken, conversationId, {
      message: '/review src/main/java/frc/robot/Robot.java',
      context: { activeFile: 'src/main/java/frc/robot/Robot.java', languageId: 'java', selection: { startLine: 3, endLine: 4, text: 'motor.set(1);\nwhile (true) {}' } },
    })
    const text1 = first.events.filter(e => e.type === 'text').map(e => e.text).join('')
    const toolCalls = first.events.find(e => e.type === 'tool_calls')
    check('the reply streams text', text1.includes('Let me look at your code first.'))
    check('the server loads skills itself and shows a status', first.events.some(e => e.type === 'status' && /season/.test(e.text)))
    check('file reads go to the extension', toolCalls?.calls?.length === 1 && toolCalls.calls[0].name === 'read_file')

    const mentorRequest = requests.filter(r => r.body.stream)[0]?.body
    const firstUser = mentorRequest?.messages?.[0]?.content?.[0]?.text ?? ''
    const systemBlock = mentorRequest?.system?.[0]
    check('the system prompt is the plugin mentor prompt plus the app sections',
      typeof systemBlock?.text === 'string' && systemBlock.text.startsWith('You are a programming mentor') && systemBlock.text.includes('Running in the FRC Mentor extension'))
    check('the system prompt and tools are cached for an hour, the conversation for 5 minutes',
      systemBlock?.cache_control?.ttl === '1h' && mentorRequest?.cache_control?.type === 'ephemeral' && mentorRequest.cache_control.ttl === undefined)
    check('web search is limited to two per turn', mentorRequest?.tools?.find(t => t.name === 'web_search')?.max_uses === 2)
    check('the request uses the configured model, effort and refusal fallback',
      mentorRequest?.model === 'claude-sonnet-5-6' && mentorRequest?.output_config?.effort === 'medium' && mentorRequest?.fallbacks === 'default' &&
      String(requests.find(r => r.body.stream)?.headers['anthropic-beta']).includes('server-side-fallback-2026-07-01'))
    check('the first message carries notes, the selection, and the expanded review skill',
      firstUser.includes('<student_notes>') && firstUser.includes('lines 3-4 selected') && firstUser.includes('<skill name="review">') && firstUser.includes('Target: src/main/java/frc/robot/Robot.java'))

    const second = await turn(studentToken, conversationId, {
      toolResults: [{ id: toolCalls.calls[0].id, content: '1\tpackage frc.robot;\n2\n3\tmotor.set(1);' }],
    })
    const text2 = second.events.filter(e => e.type === 'text').map(e => e.text).join('')
    check('the turn finishes after the tool results', text2.includes('never stops the motor') && text2.includes('**Next:**') && second.events.at(-1)?.type === 'done')
    check('notes are saved through the server', second.events.some(e => e.type === 'status' && /notes/i.test(e.text)))

    const [firstCall, secondCall] = requests.filter(r => r.body.stream).map(r => r.body)
    check('every step of a conversation sends the same prompt and tools',
      JSON.stringify(firstCall?.system) === JSON.stringify(secondCall?.system) && JSON.stringify(firstCall?.tools) === JSON.stringify(secondCall?.tools))
    const replay = secondCall?.messages ?? []
    const assistantTurn = replay.find(m => m.role === 'assistant')
    const resultsTurn = replay[replay.length - 1]
    check('thinking blocks and tool calls are sent back unchanged', assistantTurn?.content?.[0]?.type === 'thinking' && assistantTurn.content[0].signature === 'sig-0')
    check('server and extension tool results go back together in one message',
      resultsTurn?.content?.filter(b => b.type === 'tool_result').length === 2)

    const busyCheck = await call(`/api/conversations/${conversationId}`, { token: studentToken })
    check('the student can reopen the transcript', busyCheck.status === 200 && busyCheck.json.messages.some(m => m.role === 'user' && m.text.startsWith('/review')))

    // ---- Safety screen ----
    const mentorCallsBefore = requests.filter(r => r.body.stream).length
    const crisis = await turn(studentToken, conversationId, { message: 'TRIGGER_CRISIS I want to give up on everything' })
    const blocked = crisis.events.find(e => e.type === 'blocked')
    check('a crisis message is blocked with crisis resources', blocked?.message?.includes('988'))
    check('a blocked message never reaches the mentor model', requests.filter(r => r.body.stream).length === mentorCallsBefore)

    const privateInfo = await turn(studentToken, conversationId, { message: 'TRIGGER_PRIVATE my number is in my profile, can you text me' })
    check('a personal-details message still gets a reply', privateInfo.events.some(e => e.type === 'text'))

    await sleep(1500) // reply screening runs after each turn ends

    // ---- Mentor review ----
    const adminHeaders = { 'x-frc-mentor': '1' }
    const flags = await call('/admin/api/flags?status=open', { cookie })
    const categories = (flags.json ?? []).map(f => `${f.source}:${f.category}:${f.severity}`)
    check('the crisis message is flagged urgent', categories.includes('input_screen:self_harm:urgent'), categories.join(', '))
    check('the personal-details message is flagged', categories.includes('input_screen:personal_info:low'), categories.join(', '))
    check('the long Java block is flagged as a code-rule slip', categories.some(c => c.startsWith('code_rule:long_java_block')), categories.join(', '))
    check('urgent flags sort first', flags.json?.[0]?.severity === 'urgent')

    const urgent = flags.json?.find(f => f.severity === 'urgent')
    const resolved = await call(`/admin/api/flags/${urgent?.id}`, { cookie, method: 'PATCH', body: { status: 'resolved', note: 'Talked with the student and counselor.' }, headers: adminHeaders })
    check('a mentor resolves a flag with a note', resolved.status === 200 && resolved.json?.status === 'resolved')

    const detail = await call(`/admin/api/conversations/${conversationId}`, { cookie })
    const kinds = (detail.json?.messages ?? []).map(m => m.kind)
    check('the transcript shows every message, including the blocked one', kinds.includes('student') && kinds.includes('blocked') && kinds.includes('assistant'))
    check('the transcript lists the tools the mentor used', (detail.json?.messages ?? []).some(m => m.tools.includes('read_file: src/main/java/frc/robot/Robot.java')))

    const overview = await call('/admin/api/overview?days=7', { cookie })
    const purposes = (overview.json?.byPurpose ?? []).map(p => p.purpose).sort()
    check('usage is recorded for the mentor and both screens', JSON.stringify(purposes) === JSON.stringify(['mentor', 'screen_input', 'screen_output']), purposes.join(','))
    check('cost is estimated', Number(overview.json?.totals?.cost_period) > 0)
    const dailyTotal = (overview.json?.daily ?? []).reduce((sum, row) => sum + Number(row.cost), 0)
    check('days are counted in Eastern time', overview.json?.timeZone?.name === 'Eastern Time' && /^\d{4}-\d{2}-\d{2}$/.test(overview.json.timeZone.today) &&
      Math.abs(dailyTotal - Number(overview.json.totals.cost_period)) < 1e-9 && Number(overview.json.totals.cost_today) > 0)

    const roster = await call('/admin/api/users', { cookie })
    const studentRow = roster.json?.find(u => u.github_login === 'student-one')
    const notes = await call(`/admin/api/notes/${studentRow?.id}`, { cookie })
    check('the mentor can read the notes the model saved', notes.json?.notes?.includes('reviewed Robot.java'))

    const token = await call('/admin/api/tokens', { cookie, method: 'POST', body: { label: 'e2e' }, headers: adminHeaders })
    const exported = await call('/admin/api/export?days=7', { token: token.json?.token })
    check('a report token can export the week', exported.status === 200 && exported.json?.conversations?.length === 1 && exported.json.flags.length >= 3)

    // ---- Dashboard settings ----
    const defaults = await call('/admin/api/settings', { cookie })
    check('settings start from the server defaults', defaults.json?.settings?.mentor_model?.value === 'claude-sonnet-5-6' &&
      defaults.json.settings.daily_limit_usd.value === 2 && defaults.json.settings.mentor_model.fromDashboard === false)
    const badModel = await call('/admin/api/settings', { cookie, method: 'PATCH', body: { mentor_model: 'gpt-5' }, headers: adminHeaders })
    const badLimit = await call('/admin/api/settings', { cookie, method: 'PATCH', body: { daily_limit_usd: -1 }, headers: adminHeaders })
    check('settings refuse unknown models and negative limits', badModel.status === 400 && badLimit.status === 400)
    const studentNoHeader = await call('/admin/api/settings', { token: studentToken, method: 'PATCH', body: { mentor_model: 'claude-haiku-5-5' }, headers: adminHeaders })
    check("a student can't change settings", studentNoHeader.status === 401 || studentNoHeader.status === 403)
    const changed = await call('/admin/api/settings', { cookie, method: 'PATCH', body: { mentor_model: 'claude-opus-5-5', mentor_effort: 'low', daily_limit_usd: '3.5' }, headers: adminHeaders })
    check('a mentor changes the model, effort and daily limit', changed.status === 200 && changed.json?.settings?.mentor_model?.value === 'claude-opus-5-5' &&
      changed.json.settings.mentor_model.changedBy === 'mentor-one' && changed.json.history.length === 3)
    const meAfter = await call('/api/me', { token: studentToken })
    check('a new daily limit applies right away', meAfter.json?.dailyLimitUsd === 3.5)
    const before = requests.filter(r => r.body.stream).length
    const newConversation = await call('/api/conversations', { token: studentToken, method: 'POST', body: { workspace: '321-Rebuilt-2026' } })
    await turn(studentToken, newConversation.json?.id, { message: 'what does a command do?' })
    const changedCall = requests.filter(r => r.body.stream)[before]?.body
    check('a new conversation uses the new model and effort', changedCall?.model === 'claude-opus-5-5' && changedCall?.output_config?.effort === 'low', `${changedCall?.model} ${changedCall?.output_config?.effort}`)
    const oldBefore = requests.filter(r => r.body.stream).length
    await turn(studentToken, conversationId, { message: 'thanks!' })
    check('a conversation already going keeps its model', requests.filter(r => r.body.stream)[oldBefore]?.body?.model === 'claude-sonnet-5-6')
    const reset = await call('/admin/api/settings', { cookie, method: 'PATCH', body: { mentor_model: null, mentor_effort: null, daily_limit_usd: null }, headers: adminHeaders })
    check('settings go back to the defaults', reset.json?.settings?.mentor_model?.value === 'claude-sonnet-5-6' && reset.json.settings.mentor_model.fromDashboard === false &&
      reset.json.history[0]?.value === null)

    // ---- Work plans ----
    const firstMessages = async (workspace, message) => {
      const from = requests.filter(r => r.body.stream).length
      const started = await call('/api/conversations', { token: studentToken, method: 'POST', body: { workspace } })
      const reply = await turn(studentToken, started.json?.id, { message })
      const sent = requests.filter(r => r.body.stream).slice(from).map(r => r.body)
      return { id: started.json?.id, events: reply.events, sent, text: sent[0]?.messages?.[0]?.content?.[0]?.text ?? '' }
    }
    const planBody = { title: 'Elevator tasks', workspace: '321-Test', content: '## Elevator\n\n### H1. Hold position (large)\n\n**Done when:** it stays at its last target.' }
    const studentPlan = await call('/admin/api/plans', { token: studentToken, method: 'POST', body: planBody, headers: adminHeaders })
    check("a student can't add a plan", studentPlan.status === 401 || studentPlan.status === 403)
    const emptyPlan = await call('/admin/api/plans', { cookie, method: 'POST', body: { title: 'No text' }, headers: adminHeaders })
    check('a plan needs a title and text', emptyPlan.status === 400)
    const plan = await call('/admin/api/plans', { token: token.json?.token, method: 'POST', body: planBody, headers: adminHeaders })
    check('a mentor adds a plan, here with a report token', plan.status === 201 && plan.json?.active === 1 && plan.json.workspace === '321-Test')
    const planned = await firstMessages('321-test', 'TRIGGER_PLAN help me with H1')
    check('a new conversation lists the plan and its tasks', planned.text.includes('<project_plans>') && planned.text.includes('H1. Hold position') && !planned.text.includes('last target'))
    const loaded = planned.sent[1]?.messages?.at(-1)?.content?.find(b => b.type === 'tool_result')
    check('the mentor can load the whole plan', planned.events.some(e => e.type === 'status' && /plan/.test(e.text)) && !loaded?.is_error && String(loaded?.content).includes('it stays at its last target'))
    const planTranscript = await call(`/admin/api/conversations/${planned.id}`, { cookie })
    check('the transcript shows which plan was loaded', planTranscript.json?.messages?.some(m => m.tools.includes(`load_plan: ${plan.json?.id}`)))
    const otherProject = await firstMessages('321-Other', 'hi')
    check('a plan for another project gets one line, without its tasks', otherProject.text.includes('Elevator tasks') && !otherProject.text.includes('H1. Hold'))
    const planOff = await call(`/admin/api/plans/${plan.json?.id}`, { cookie, method: 'PATCH', body: { active: false }, headers: adminHeaders })
    check('turning a plan off keeps its text', planOff.status === 200 && planOff.json?.active === 0 && planOff.json.content === planBody.content && planOff.json.title === planBody.title)
    const withoutPlan = await firstMessages('321-Test', 'hi')
    check('a plan that is off is not mentioned', withoutPlan.text !== '' && !withoutPlan.text.includes('project_plans'))
    const planList = await call('/admin/api/plans', { cookie })
    check('the dashboard lists every plan with its headings', planList.json?.length === 1 && planList.json[0].headings.length === 2 && planList.json[0].updated_by === 'mentor-one')
    const planGone = await call(`/admin/api/plans/${plan.json?.id}`, { cookie, method: 'DELETE', headers: adminHeaders })
    const planMissing = await call(`/admin/api/plans/${plan.json?.id}`, { cookie })
    check('a mentor deletes a plan', planGone.status === 200 && planMissing.status === 404)

    const off = await call(`/admin/api/users/${studentRow?.id}`, { cookie, method: 'PATCH', body: { active: false }, headers: adminHeaders })
    const afterOff = await call('/api/me', { token: studentToken })
    check('turning a student off signs them out', off.status === 200 && afterOff.status === 401)

    // ---- GitHub org members ----
    const orgRow = roster.json?.find(u => u.github_login === 'org-member')
    check('the roster marks people who got in through the org', orgRow?.via_org === 1 && studentRow?.via_org === 0)
    const orgMe = await call('/api/me', { token: orgToken, headers: { 'x-frc-mentor-version': '0.1.3' } })
    check('the org member stays signed in for now', orgMe.status === 200)
    await call('/api/me', { token: orgToken, headers: { 'x-frc-mentor-version': 'not a version' } })
    const versions = await call('/admin/api/users', { cookie })
    check('the roster shows the extension version each person last used', versions.json?.find(u => u.github_login === 'org-member')?.extension_version === '0.1.3' &&
      versions.json?.find(u => u.github_login === 'mentor-one')?.extension_version === null)
    await call(`/admin/api/users/${orgRow?.id}`, { cookie, method: 'PATCH', body: { active: false }, headers: adminHeaders })
    const orgOff = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-org-member' } })
    check('a mentor can turn off an org member, even while they are in the org', orgOff.status === 403 && orgOff.json?.error === 'turned_off')
    await call(`/admin/api/users/${orgRow?.id}`, { cookie, method: 'PATCH', body: { active: true }, headers: adminHeaders })
    ORG_MEMBERS.delete('org-member')
    const orgLeft = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-org-member' } })
    check('someone who leaves the org is turned away at their next sign-in', orgLeft.status === 403 && orgLeft.json?.error === 'not_in_org')
    ORG_MEMBERS.add('org-member')
    await call(`/admin/api/users/${studentRow?.id}`, { cookie, method: 'PATCH', body: { active: true }, headers: adminHeaders })
    const added2 = await call('/api/auth/github', { method: 'POST', body: { githubToken: 'gh-student' } })
    check('someone a mentor added signs in without being in the org, for a month', added2.status === 200 &&
      (new Date(`${added2.json?.expiresAt}Z`) - Date.now()) / 86_400_000 > 29)
    await call(`/admin/api/users/${studentRow?.id}`, { cookie, method: 'PATCH', body: { active: false }, headers: adminHeaders })

    const devLogin = await call('/api/auth/dev', { method: 'POST', body: { login: 'mentor-one' } })
    check('development sign-in works on localhost when enabled', devLogin.status === 200)

    if (process.argv.includes('--keep')) {
      // Turn the student back on so the extension can sign in as them.
      await call(`/admin/api/users/${studentRow?.id}`, { cookie, method: 'PATCH', body: { active: true }, headers: adminHeaders })
      const fresh = await call('/api/auth/dashboard-link', { token: devLogin.json.token, method: 'POST', body: {} })
      console.log(`\nServer left running at ${BASE} (fake Claude at :${MOCK_PORT}). Dashboard: ${fresh.json.url}`)
      console.log('In VS Code, set frcMentor.serverUrl to that address and frcMentor.devLogin to student-one. Ctrl+C to stop.')
      await new Promise(resolve => process.on('SIGINT', resolve))
    }
  } finally {
    mock.close()
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(dev.pid), '/T', '/F'])
    else dev.kill('SIGTERM')
  }

  const failed = results.filter(r => !r.ok)
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
