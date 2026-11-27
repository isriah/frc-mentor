// The FRC Mentor chat panel. Runs inside a VS Code webview; the extension does the real work.
;(function () {
  'use strict'
  const vscode = acquireVsCodeApi()
  const app = document.getElementById('app')

  // The mentor buttons come from the extension, which reads them from the plugin's
  // hooks/shared.ts, so the panel always shows the same ones as the Claude Code plugin.
  const BUTTONS = JSON.parse(app.dataset.buttons || '[]')
  const EXAMPLES = [
    'review my elevator code',
    'how does our intake work?',
    'is this clean enough to merge?',
    'what should we add next?',
    'how should I make the robot auto-align?',
  ]
  const LEADING_COMMAND = /^\/[\w:-]+\s*/
  const FILE_REFERENCE = /^((?:[\w.-]+\/)*[\w.-]+\.(?:java|kt|gradle|json|md|html|svg|txt|csv|yaml|yml|xml|properties))(?::(\d+)(?:-\d+)?)?$/

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value)
      else if (key === 'class') el.className = value
      else el.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue
      el.append(child instanceof Node ? child : String(child))
    }
    return el
  }

  /** Sets HTML the extension rendered from Markdown (raw HTML is disabled there), then wires up links. */
  function setRendered(el, html) {
    el.innerHTML = html
    for (const code of el.querySelectorAll('code')) {
      if (code.closest('pre')) continue
      const match = FILE_REFERENCE.exec(code.textContent.trim())
      if (match) {
        code.classList.add('file-link')
        code.title = 'Open in the editor'
        code.dataset.path = match[1]
        code.dataset.line = match[2] || ''
        code.setAttribute('role', 'link')
        code.tabIndex = 0
      }
    }
  }

  // ---- Screens ----

  let current = { phase: null }
  let messages, input, sendButton, stopButton, contextChip, assistant, emptyState

  function render(state) {
    const phaseChanged = state.phase !== current.phase
    current = state
    if (!phaseChanged) {
      if (state.phase === 'ready') updateBusy()
      else if (state.phase === 'signed-out') renderSignIn(state)
      return
    }
    if (state.phase === 'no-server') renderNoServer()
    else if (state.phase === 'signed-out') renderSignIn(state)
    else if (state.phase === 'disclosure') renderDisclosure(state)
    else renderChat()
  }

  function renderNoServer() {
    app.replaceChildren(h('div', { class: 'screen' },
      h('h2', {}, 'FRC Mentor'),
      h('p', {}, "This project doesn't have an FRC Mentor server address yet. Ask a team mentor for it."),
      h('button', { onclick: () => vscode.postMessage({ type: 'openSettings' }) }, 'Open settings')))
  }

  function renderSignIn(state) {
    app.replaceChildren(h('div', { class: 'screen' },
      h('h2', {}, 'FRC Mentor'),
      h('p', {}, "The team's AI programming mentor. Sign in with the GitHub account your mentors added to the roster."),
      h('button', { onclick: event => { event.target.disabled = true; vscode.postMessage({ type: 'signIn' }) } }, 'Sign in with GitHub'),
      state.error ? h('p', { class: 'error' }, state.error) : null,
      h('p', { class: 'muted small' }, `Server: ${state.server || ''}`)))
  }

  function renderDisclosure(state) {
    app.replaceChildren(h('div', { class: 'screen' },
      h('h2', {}, 'Before you start'),
      h('ul', { class: 'disclosure' },
        h('li', {}, h('strong', {}, 'FRC Mentor is an AI, not a person.'), ' It can be wrong. Check its answers, and ask a team mentor when you’re not sure.'),
        h('li', {}, h('strong', {}, 'Team mentors can read every conversation here.')),
        h('li', {}, 'Don’t share personal information, like your full name, address, phone number, or passwords.'),
        h('li', {}, 'It won’t write your code for you. It helps you write it yourself.'),
        h('li', {}, 'It can read the files in your robot project and save teaching pages in an ', h('code', {}, 'ai-sandbox'), ' folder. It can’t change your code.')),
      h('button', { onclick: () => vscode.postMessage({ type: 'acceptDisclosure' }) }, 'I understand'),
      state.error ? h('p', { class: 'error' }, state.error) : null))
  }

  function renderChat() {
    messages = h('div', { class: 'messages', role: 'log', 'aria-live': 'polite' })
    emptyState = h('div', { class: 'empty' },
      h('p', {}, 'Ask about your robot code. For example:'),
      h('ul', {}, EXAMPLES.map(text => h('li', {}, h('button', { class: 'example', onclick: () => { input.value = text; input.focus() } }, text)))),
      h('p', { class: 'muted small' }, 'Select code in the editor first to ask about it.'))
    messages.append(emptyState)

    input = h('textarea', { rows: 3, placeholder: 'Ask about your robot code...', 'aria-label': 'Message' })
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault()
        send()
      }
    })
    sendButton = h('button', { onclick: send }, 'Send')
    stopButton = h('button', { class: 'secondary', onclick: () => vscode.postMessage({ type: 'stop' }), hidden: true }, 'Stop')
    contextChip = h('button', { class: 'chip', hidden: true, onclick: () => vscode.postMessage({ type: 'toggleContext' }) })

    const buttons = h('div', { class: 'mentor-buttons', role: 'toolbar', 'aria-label': 'Ask the mentor' },
      BUTTONS.map(button => h('button', {
        class: 'mentor-button',
        title: button.description,
        onclick: () => {
          const rest = input.value.trimStart().replace(LEADING_COMMAND, '')
          input.value = `${button.command} ${rest}`
          input.focus()
          input.setSelectionRange(input.value.length, input.value.length)
        },
      }, button.label)))

    app.replaceChildren(
      h('div', { class: 'banner', role: 'note' }, 'AI mentor, not a person. Team mentors can read these chats. Check its answers.'),
      messages,
      h('div', { class: 'composer' }, buttons, contextChip, input,
        h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Enter to send, Shift+Enter for a new line'), stopButton, sendButton)))
    messages.addEventListener('click', onMessageClick)
    messages.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.classList && event.target.classList.contains('file-link')) onMessageClick(event)
    })
    updateBusy()
    const saved = vscode.getState()
    if (saved && saved.draft) input.value = saved.draft
    input.addEventListener('input', () => vscode.setState({ draft: input.value }))
  }

  function updateBusy() {
    if (!sendButton) return
    sendButton.disabled = !!current.busy
    stopButton.hidden = !current.busy
  }

  function send() {
    const text = input.value.trim()
    if (!text || current.busy) return
    input.value = ''
    vscode.setState({ draft: '' })
    vscode.postMessage({ type: 'send', text })
  }

  function onMessageClick(event) {
    const link = event.target.closest('a')
    if (link) {
      event.preventDefault()
      vscode.postMessage({ type: 'openLink', href: link.getAttribute('href') })
      return
    }
    const file = event.target.closest('.file-link')
    if (file) {
      vscode.postMessage({ type: 'openFile', path: file.dataset.path, line: Number(file.dataset.line || 0) })
    }
  }

  // ---- Messages ----

  function nearBottom() {
    return messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80
  }

  function append(el) {
    const stick = nearBottom()
    if (emptyState && emptyState.isConnected) emptyState.remove()
    messages.append(el)
    if (stick) messages.scrollTop = messages.scrollHeight
  }

  function addUser(text, contextLabel, blocked) {
    append(h('div', { class: `message user${blocked ? ' blocked' : ''}` },
      contextLabel ? h('div', { class: 'attached muted small' }, `With ${contextLabel}`) : null,
      h('div', { class: 'text' }, text)))
  }

  function addAssistant(html) {
    const el = h('div', { class: 'message assistant' })
    if (html) {
      const segment = h('div', { class: 'segment' })
      setRendered(segment, html)
      el.append(segment)
    }
    append(el)
    return el
  }

  window.addEventListener('message', event => {
    const message = event.data
    switch (message.type) {
      case 'state':
        render(message)
        break
      case 'context':
        if (!contextChip) break
        contextChip.hidden = !message.label
        contextChip.textContent = message.label ? `${message.included ? 'With' : 'Without'} ${message.label}` : ''
        contextChip.classList.toggle('off', !message.included)
        contextChip.title = message.included ? 'The mentor will see this file and selection. Click to leave it out.' : 'Click to include this file and selection.'
        break
      case 'reset':
        if (!messages) break
        messages.replaceChildren(emptyState)
        for (const m of message.messages) {
          if (m.role === 'user') addUser(m.text, null, m.blocked)
          else addAssistant(m.html)
        }
        messages.scrollTop = messages.scrollHeight
        break
      case 'user':
        addUser(message.text, message.contextLabel)
        break
      case 'assistantStart':
        assistant = addAssistant()
        assistant.append(h('div', { class: 'thinking muted small' }, 'Thinking...'))
        break
      case 'segment': {
        if (!assistant) break
        const stick = nearBottom()
        const thinking = assistant.querySelector('.thinking')
        if (thinking) thinking.remove()
        let segment = assistant.querySelector(`.segment[data-id="${message.id}"]`)
        if (!segment) {
          segment = h('div', { class: 'segment', 'data-id': String(message.id) })
          assistant.append(segment)
        }
        setRendered(segment, message.html)
        if (stick) messages.scrollTop = messages.scrollHeight
        break
      }
      case 'status': {
        if (!assistant) break
        const stick = nearBottom()
        assistant.querySelector('.thinking')?.remove()
        // Steps in a row share one collapsed line; text from the mentor starts a new group.
        let steps = assistant.lastElementChild
        if (!steps || !steps.classList.contains('steps')) {
          steps = h('details', { class: 'steps muted small' },
            h('summary', {}, h('span', { class: 'count' }), h('span', { class: 'latest' })),
            h('div', { class: 'list' }))
          assistant.append(steps)
        }
        steps.querySelector('.list').append(h('div', { class: 'status' }, message.text))
        const count = steps.querySelector('.list').childElementCount
        steps.querySelector('.count').textContent = count === 1 ? '1 step' : `${count} steps`
        steps.querySelector('.latest').textContent = message.text.replace(/\S*\//g, '')
        if (stick) messages.scrollTop = messages.scrollHeight
        break
      }
      case 'notice': {
        const target = assistant || addAssistant()
        target.querySelector('.thinking')?.remove()
        const note = h('div', { class: `notice ${message.kind}` })
        setRendered(note, message.html)
        target.append(note)
        messages.scrollTop = messages.scrollHeight
        break
      }
      case 'done':
        if (assistant) {
          assistant.querySelector('.thinking')?.remove()
          for (const steps of assistant.querySelectorAll('.steps')) steps.classList.add('finished')
          if (!assistant.childElementCount) assistant.remove()
        }
        assistant = null
        input && input.focus()
        break
      case 'focusInput':
        input && input.focus()
        break
    }
  })

  vscode.postMessage({ type: 'ready' })
})()
