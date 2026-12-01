import MarkdownIt from 'markdown-it'
import * as path from 'node:path'
import * as vscode from 'vscode'
import { MENTOR_BUTTONS } from '../../plugins/frc-mentor/hooks/shared'
import { ApiError, MentorApi, type IdeContext, type PublicUser, type TurnBody } from './api'
import { describeToolCall, isSecretPath, resolveInside, toProjectPath } from './paths'
import { runTool } from './tools'

// Raw HTML in replies is shown as text, never rendered.
const markdown = new MarkdownIt({ html: false, linkify: true })

const CONVERSATION_KEY = 'frcMentor.conversation'
// read:org lets the server check team membership when the server limits sign-in to a GitHub org.
const GITHUB_SCOPES = ['read:user', 'read:org']
const RENDER_INTERVAL_MS = 60
const MAX_SELECTION_CHARS = 50_000

type Phase = 'no-server' | 'signed-out' | 'disclosure' | 'ready'

function tokenKey(server: string): string {
  return `frcMentor.token:${server}`
}

export function serverUrl(): string | undefined {
  const raw = vscode.workspace.getConfiguration('frcMentor').get<string>('serverUrl', '').trim()
  if (!/^https?:\/\/[^\s/]+/i.test(raw)) {
    return undefined
  }
  return raw.replace(/\/+$/, '')
}

/** The mentor buttons, as the panel shows them: the same ones as the plugin, with short commands. */
function panelButtons(): string {
  const buttons = MENTOR_BUTTONS.map(button => ({ label: button.label, command: `/${button.skill}`, description: button.description }))
  return JSON.stringify(buttons).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}

/** The open file and selection, if the file is in the project and isn't a secrets file. */
function editorContext(): { context: IdeContext; label: string } | undefined {
  const editor = vscode.window.activeTextEditor
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!editor || !folder || editor.document.uri.scheme !== 'file') {
    return undefined
  }
  const absolute = editor.document.uri.fsPath
  if (!resolveInside(folder.uri.fsPath, toProjectPath(folder.uri.fsPath, absolute))) {
    return undefined
  }
  const activeFile = toProjectPath(folder.uri.fsPath, absolute)
  if (isSecretPath(activeFile)) {
    return undefined
  }
  const context: IdeContext = { workspace: folder.name, activeFile, languageId: editor.document.languageId }
  const name = path.basename(absolute)
  const selection = editor.selection
  if (selection.isEmpty) {
    return { context, label: name }
  }
  const endLine = selection.end.character === 0 && selection.end.line > selection.start.line ? selection.end.line : selection.end.line + 1
  const text = editor.document.getText(selection).slice(0, MAX_SELECTION_CHARS)
  context.selection = { startLine: selection.start.line + 1, endLine, text }
  const lines = endLine === selection.start.line + 1 ? `line ${endLine}` : `lines ${selection.start.line + 1}-${endLine}`
  return { context, label: `${name} · ${lines}` }
}

export class MentorView implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView
  private api?: MentorApi
  private user?: PublicUser
  private phase: Phase = 'signed-out'
  private conversationId?: string
  private busy = false
  private abort?: AbortController
  private includeContext = true
  private signInError?: string

  constructor(private readonly extension: vscode.ExtensionContext) {
    extension.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(() => this.postContext()),
      vscode.window.onDidChangeTextEditorSelection(() => this.postContext()),
      vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('frcMentor.serverUrl')) {
          void this.refresh()
        }
      }),
    )
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view
    const media = vscode.Uri.joinPath(this.extension.extensionUri, 'media')
    view.webview.options = { enableScripts: true, localResourceRoots: [media] }
    view.webview.html = this.html(view.webview, media)
    view.webview.onDidReceiveMessage(message => this.onMessage(message), undefined, this.extension.subscriptions)
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const scriptNonce = nonce()
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'chat.css'))
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'chat.js'))
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} https: data:; script-src 'nonce-${scriptNonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${css}">
<title>FRC Mentor</title>
</head>
<body>
<div id="app" data-buttons="${panelButtons()}"></div>
<script nonce="${scriptNonce}" src="${js}"></script>
</body>
</html>`
  }

  private post(message: Record<string, unknown>): void {
    void this.view?.webview.postMessage(message)
  }

  private postState(): void {
    this.post({
      type: 'state',
      phase: this.phase,
      login: this.user?.login,
      role: this.user?.role,
      busy: this.busy,
      error: this.signInError,
      server: this.api?.baseUrl,
    })
  }

  private postContext(): void {
    const current = editorContext()
    this.post({ type: 'context', label: current?.label ?? null, included: this.includeContext })
  }

  // ---- Sign-in ----

  private refreshing?: Promise<void>

  /** Loads the saved sign-in. Calls that overlap (the startup check-in and the panel opening) share one load. */
  refresh(): Promise<void> {
    this.refreshing ??= this.load().finally(() => {
      this.refreshing = undefined
    })
    return this.refreshing
  }

  private async load(): Promise<void> {
    const server = serverUrl()
    if (!server) {
      this.api = undefined
      this.phase = 'no-server'
      this.postState()
      return
    }
    const token = await this.extension.secrets.get(tokenKey(server))
    this.api = new MentorApi(server, token, this.version)
    if (!token) {
      this.setUser(undefined)
      this.postState()
      return
    }
    try {
      const { user } = await this.api.me()
      this.setUser(user)
      this.signInError = undefined
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await this.extension.secrets.delete(tokenKey(server))
        this.api.setToken(undefined)
        this.setUser(undefined)
        await this.signInQuietly()
      } else {
        this.setUser(undefined)
        this.signInError = (error as Error).message
      }
    }
    this.postState()
    this.postContext()
    // Without the panel (the startup check-in), leave the conversation for the panel to load when it opens.
    if (this.phase === 'ready' && this.view) {
      await this.restoreConversation()
    }
  }

  private get version(): string {
    return String(this.extension.extension.packageJSON.version ?? '')
  }

  /**
   * Loads the sign-in when VS Code starts, without the panel open. That reports the running version
   * for the roster, and shows mentors the dashboard command (frcMentor.isMentor) right away.
   */
  async checkIn(): Promise<void> {
    if (serverUrl()) {
      await this.refresh().catch(() => undefined)
    }
  }

  private setUser(user: PublicUser | undefined): void {
    this.user = user
    this.phase = !user ? 'signed-out' : user.disclosureAccepted ? 'ready' : 'disclosure'
    void vscode.commands.executeCommand('setContext', 'frcMentor.isMentor', user?.role === 'mentor')
  }

  private async signIn(): Promise<void> {
    if (!this.api) {
      return
    }
    try {
      const devLogin = vscode.workspace.getConfiguration('frcMentor').get<string>('devLogin', '').trim()
      let result
      if (devLogin) {
        result = await this.api.signInForDevelopment(devLogin)
      } else {
        const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { createIfNone: true })
        result = await this.api.signInWithGithub(session.accessToken)
      }
      await this.useSignIn(result)
      this.postState()
      this.postContext()
      if (this.phase === 'ready') {
        await this.restoreConversation()
      }
    } catch (error) {
      this.signInError = (error as Error).message
      this.postState()
    }
  }

  private async useSignIn(result: { token: string; user: PublicUser }): Promise<void> {
    await this.extension.secrets.store(tokenKey(this.api!.baseUrl), result.token)
    this.api!.setToken(result.token)
    this.signInError = undefined
    this.setUser(result.user)
  }

  /**
   * Signs in again with the GitHub sign-in VS Code already holds, without asking. Org members' sessions
   * last a day, so this is how their membership gets rechecked. Returns whether it worked.
   */
  private async signInQuietly(): Promise<boolean> {
    if (!this.api || vscode.workspace.getConfiguration('frcMentor').get<string>('devLogin', '').trim()) {
      return false
    }
    try {
      const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { silent: true })
      if (!session) {
        return false
      }
      await this.useSignIn(await this.api.signInWithGithub(session.accessToken))
      return true
    } catch (error) {
      // Show why, such as having left the org, on the sign-in screen.
      this.signInError = (error as Error).message
      return false
    }
  }

  async signOut(): Promise<void> {
    if (this.api) {
      await this.api.signOut().catch(() => undefined)
      await this.extension.secrets.delete(tokenKey(this.api.baseUrl))
      this.api.setToken(undefined)
    }
    this.conversationId = undefined
    this.setUser(undefined)
    this.post({ type: 'reset', messages: [] })
    this.postState()
  }

  private async acceptDisclosure(): Promise<void> {
    if (!this.api || !this.user) {
      return
    }
    try {
      await this.api.acceptDisclosure()
      this.setUser({ ...this.user, disclosureAccepted: true })
      this.postState()
      this.postContext()
    } catch (error) {
      this.signInError = (error as Error).message
      this.postState()
    }
  }

  // ---- Conversations ----

  private async restoreConversation(): Promise<void> {
    const saved = this.extension.workspaceState.get<{ server: string; id: string }>(CONVERSATION_KEY)
    if (saved && saved.server === this.api?.baseUrl && saved.id !== this.conversationId) {
      await this.loadConversation(saved.id).catch(() => this.newConversation())
    }
  }

  private async loadConversation(id: string): Promise<void> {
    if (!this.api) {
      return
    }
    const transcript = await this.api.transcript(id)
    this.conversationId = id
    await this.extension.workspaceState.update(CONVERSATION_KEY, { server: this.api.baseUrl, id })
    this.post({
      type: 'reset',
      messages: transcript.messages.map(message =>
        message.role === 'user'
          ? { role: 'user', text: message.text, blocked: message.kind === 'blocked' }
          : { role: 'assistant', html: markdown.render(message.text) },
      ),
    })
  }

  async newConversation(): Promise<void> {
    if (this.busy) {
      void vscode.window.showInformationMessage('Wait for the mentor to finish, or press Stop first.')
      return
    }
    this.conversationId = undefined
    await this.extension.workspaceState.update(CONVERSATION_KEY, undefined)
    this.post({ type: 'reset', messages: [] })
  }

  async pickConversation(): Promise<void> {
    if (!this.api || this.phase !== 'ready') {
      return
    }
    if (this.busy) {
      void vscode.window.showInformationMessage('Wait for the mentor to finish, or press Stop first.')
      return
    }
    try {
      const conversations = await this.api.listConversations()
      const pick = await vscode.window.showQuickPick(
        conversations.map(c => ({ label: c.title ?? '(empty conversation)', description: c.updated_at, id: c.id })),
        { placeHolder: 'Open an earlier conversation' },
      )
      if (pick) {
        await this.loadConversation(pick.id)
      }
    } catch (error) {
      void vscode.window.showErrorMessage((error as Error).message)
    }
  }

  async focusForSelection(): Promise<void> {
    await vscode.commands.executeCommand('frcMentor.chat.focus')
    this.includeContext = true
    this.postContext()
    this.post({ type: 'focusInput' })
  }

  async openDashboard(): Promise<void> {
    if (!this.user) {
      await this.refresh()
    }
    if (!this.api || this.user?.role !== 'mentor') {
      void vscode.window.showInformationMessage('Sign in to FRC Mentor as a mentor first.')
      return
    }
    try {
      const { url } = await this.api.dashboardLink()
      await vscode.env.openExternal(vscode.Uri.parse(url))
    } catch (error) {
      void vscode.window.showErrorMessage((error as Error).message)
    }
  }

  // ---- Sending a message ----

  private async send(text: string): Promise<void> {
    if (!this.api || this.phase !== 'ready' || this.busy || text.trim() === '') {
      return
    }
    const attached = this.includeContext ? editorContext() : undefined
    this.busy = true
    this.abort = new AbortController()
    this.postState()
    this.post({ type: 'user', text, contextLabel: attached?.label })

    let segment = 0
    let segmentText = ''
    let renderTimer: NodeJS.Timeout | undefined
    const flush = () => {
      if (renderTimer) {
        clearTimeout(renderTimer)
        renderTimer = undefined
      }
      if (segmentText) {
        this.post({ type: 'segment', id: segment, html: markdown.render(segmentText) })
      }
    }
    const newSegment = () => {
      flush()
      if (segmentText) {
        segment++
        segmentText = ''
      }
    }

    this.post({ type: 'assistantStart' })
    try {
      if (!this.conversationId) {
        const workspace = vscode.workspace.workspaceFolders?.[0]?.name
        this.conversationId = (await this.api.createConversation(workspace)).id
        await this.extension.workspaceState.update(CONVERSATION_KEY, { server: this.api.baseUrl, id: this.conversationId })
      }
      let body: TurnBody | undefined = { message: text, context: attached?.context }
      while (body) {
        const next: TurnBody | undefined = await (async () => {
          let followUp: TurnBody | undefined
          for await (const event of this.api!.turn(this.conversationId!, body, this.abort!.signal)) {
            switch (event.type) {
              case 'text':
                segmentText += event.text
                renderTimer ??= setTimeout(flush, RENDER_INTERVAL_MS)
                break
              case 'status':
                newSegment()
                this.post({ type: 'status', text: event.text })
                break
              case 'tool_calls': {
                newSegment()
                const results = []
                for (const call of event.calls) {
                  this.post({ type: 'status', text: describeToolCall(call) })
                  results.push(await runTool(call))
                }
                followUp = { toolResults: results }
                break
              }
              case 'blocked':
                newSegment()
                this.post({ type: 'notice', kind: 'blocked', html: markdown.render(event.message) })
                break
              case 'notice':
              case 'error':
                newSegment()
                this.post({ type: 'notice', kind: event.type, html: markdown.render(event.message) })
                break
              case 'done':
                break
            }
          }
          return followUp
        })()
        body = next
      }
      flush()
    } catch (error) {
      flush()
      if ((error as Error).name === 'AbortError') {
        this.post({ type: 'notice', kind: 'notice', html: markdown.render('Stopped.') })
      } else if (error instanceof ApiError && error.status === 401) {
        await this.extension.secrets.delete(tokenKey(this.api.baseUrl))
        this.api.setToken(undefined)
        this.setUser(undefined)
        if (await this.signInQuietly()) {
          this.post({ type: 'notice', kind: 'notice', html: markdown.render('Your sign-in was renewed. Send your message again.') })
        } else {
          this.signInError ??= 'Your sign-in expired. Sign in again.'
        }
      } else if (error instanceof ApiError && error.code === 'disclosure') {
        await this.refresh()
      } else {
        this.post({ type: 'notice', kind: 'error', html: markdown.render((error as Error).message) })
      }
    } finally {
      this.busy = false
      this.abort = undefined
      this.post({ type: 'done' })
      this.postState()
    }
  }

  // ---- Messages from the panel ----

  private async onMessage(message: { type: string; [key: string]: unknown }): Promise<void> {
    switch (message.type) {
      case 'ready':
        await this.refresh()
        break
      case 'signIn':
        await this.signIn()
        break
      case 'acceptDisclosure':
        await this.acceptDisclosure()
        break
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'frcMentor.serverUrl')
        break
      case 'send':
        await this.send(String(message.text ?? ''))
        break
      case 'stop':
        this.abort?.abort()
        break
      case 'newConversation':
        await this.newConversation()
        break
      case 'toggleContext':
        this.includeContext = !this.includeContext
        this.postContext()
        break
      case 'openLink': {
        const href = String(message.href ?? '')
        if (/^https?:\/\//i.test(href)) {
          await vscode.env.openExternal(vscode.Uri.parse(href))
        }
        break
      }
      case 'openFile':
        await this.openFile(String(message.path ?? ''), Number(message.line ?? 0))
        break
    }
  }

  private async openFile(projectPath: string, line: number): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]
    const absolute = folder ? resolveInside(folder.uri.fsPath, projectPath) : undefined
    if (!folder || !absolute) {
      return
    }
    let uri = vscode.Uri.file(absolute)
    try {
      await vscode.workspace.fs.stat(uri)
    } catch {
      // The mentor often names a file without its folder; find it.
      const found = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, `**/${projectPath}`), '**/{build,.git}/**', 1)
      if (!found[0]) {
        return
      }
      uri = found[0]
    }
    if (/\.(html|svg)$/i.test(uri.fsPath)) {
      await vscode.env.openExternal(uri)
      return
    }
    const document = await vscode.workspace.openTextDocument(uri)
    const position = new vscode.Position(Math.max(0, line - 1), 0)
    await vscode.window.showTextDocument(document, {
      preview: true,
      selection: line > 0 ? new vscode.Range(position, position) : undefined,
    })
  }
}
