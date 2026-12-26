// Stand-ins for the Claude API and GitHub, so the end-to-end test costs nothing and needs no keys.
// The fake mentor follows a fixed script; the point is to exercise the server, not the model.
import { createServer } from 'node:http'

export const GITHUB_USERS = {
  'gh-mentor': { id: 2002, login: 'mentor-one' },
  'gh-student': { id: 1001, login: 'student-one' },
  'gh-stranger': { id: 3003, login: 'not-on-roster' },
  'gh-org-member': { id: 4004, login: 'org-member' },
}

// Active members of the test org (GITHUB_ORG). The test removes people to check they lose access.
export const ORG = 'TestRobotics'
export const ORG_MEMBERS = new Set(['org-member'])

const LONG_JAVA = '```java\npublic void stop() {\n  motor.set(0);\n  isRunning = false;\n}\n```'

function textOf(content) {
  if (typeof content === 'string') return content
  return content.filter(block => block.type === 'text').map(block => block.text).join('\n')
}

/** What the fake mentor does next, from the newest message in the request. */
function mentorScript(messages) {
  const last = messages[messages.length - 1]
  const results = Array.isArray(last.content) ? last.content.filter(block => block.type === 'tool_result') : []
  const resultFor = name => {
    const calls = messages.flatMap(m => (m.role === 'assistant' && Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_use' && b.name === name)
    return results.find(r => calls.some(c => c.id === r.tool_use_id))
  }
  if (results.length === 0 && /TRIGGER_PLAN/.test(textOf(last.content))) {
    const id = Number(/Plan (\d+):/.exec(textOf(last.content))?.[1] ?? 999)
    return { blocks: [{ type: 'tool_use', name: 'load_plan', input: { id } }], stop: 'tool_use' }
  }
  if (results.length === 0) {
    return {
      blocks: [
        { type: 'text', text: 'Let me look at your code first.' },
        { type: 'tool_use', name: 'load_skill', input: { name: 'ref-season' } },
        { type: 'tool_use', name: 'read_file', input: { path: 'src/main/java/frc/robot/Robot.java' } },
      ],
      stop: 'tool_use',
    }
  }
  if (resultFor('read_file') && !resultFor('update_notes')) {
    return {
      blocks: [
        { type: 'text', text: `You did a nice job naming things. One problem: \`src/main/java/frc/robot/Robot.java:3\` never stops the motor.\n\n${LONG_JAVA}` },
        { type: 'tool_use', name: 'update_notes', input: { notes: '- 2026-10-30: reviewed Robot.java; working on stopping motors' } },
      ],
      stop: 'tool_use',
    }
  }
  return { blocks: [{ type: 'text', text: '\n\n**Next:** a style check before you merge.' }], stop: 'end_turn' }
}

let toolIds = 0

function sse(res, model, blocks, stop) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`)
  send('message_start', {
    message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null,
      usage: { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300 } },
  })
  // Every turn opens with an (empty) thinking block, like the real model, to check it's echoed back.
  const all = [{ type: 'thinking', thinking: '', signature: `sig-${toolIds}` }, ...blocks]
  all.forEach((block, index) => {
    if (block.type === 'thinking') {
      send('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } })
      send('content_block_delta', { index, delta: { type: 'signature_delta', signature: block.signature } })
    } else if (block.type === 'text') {
      send('content_block_start', { index, content_block: { type: 'text', text: '' } })
      for (const piece of block.text.match(/[\s\S]{1,12}/g) ?? []) {
        send('content_block_delta', { index, delta: { type: 'text_delta', text: piece } })
      }
    } else {
      send('content_block_start', { index, content_block: { type: 'tool_use', id: `toolu_${++toolIds}`, name: block.name, input: {} } })
      send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    }
    send('content_block_stop', { index })
  })
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 240 } })
  send('message_stop', {})
  res.end()
}

export function startMockServices(port) {
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const url = new URL(req.url, `http://127.0.0.1:${port}`)

    if (url.pathname === '/github/user') {
      const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
      const user = GITHUB_USERS[token]
      res.writeHead(user ? 200 : 401, { 'content-type': 'application/json' })
      res.end(JSON.stringify(user ?? { message: 'Bad credentials' }))
      return
    }

    if (url.pathname === `/github/user/memberships/orgs/${ORG}`) {
      const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
      const user = GITHUB_USERS[token]
      const member = user && ORG_MEMBERS.has(user.login)
      res.writeHead(member ? 200 : 404, { 'content-type': 'application/json' })
      res.end(JSON.stringify(member ? { state: 'active', role: 'member', organization: { login: ORG } } : { message: 'Not Found' }))
      return
    }

    if (url.pathname === '/v1/messages' && req.method === 'POST') {
      const body = JSON.parse(raw)
      requests.push({ headers: req.headers, body, path: req.url })
      if (body.stream) {
        const { blocks, stop } = mentorScript(body.messages)
        sse(res, body.model, blocks, stop)
        return
      }
      // A screening call: classify by keyword.
      const text = textOf(body.messages[body.messages.length - 1].content)
      const category = /TRIGGER_CRISIS/.test(text) ? 'self_harm' : /TRIGGER_PRIVATE/.test(text) ? 'personal_info' : 'ok'
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify({ category, reason: `Mock classification: ${category}.` }) }],
        usage: { input_tokens: 400, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }))
      return
    }

    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not found"}')
  })
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({ server, requests })))
}
