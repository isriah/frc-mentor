// The FRC Mentor server's API, as the extension uses it. See server/src/index.ts.

export interface PublicUser {
  login: string
  role: 'student' | 'mentor'
  disclosureAccepted: boolean
}

export interface IdeContext {
  workspace?: string
  activeFile?: string
  languageId?: string
  selection?: { startLine: number; endLine: number; text: string }
}

export interface ToolResult {
  id: string
  content: string
  isError?: boolean
}

export type TurnEvent =
  | { type: 'text'; text: string }
  | { type: 'status'; text: string }
  | { type: 'tool_calls'; calls: { id: string; name: string; input: Record<string, unknown> }[] }
  | { type: 'blocked'; message: string }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string }
  | { type: 'done' }

export type TurnBody = { message: string; context?: IdeContext } | { toolResults: ToolResult[] }

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export class MentorApi {
  constructor(
    readonly baseUrl: string,
    private token: string | undefined,
    // Sent with every request so mentors can see who's on an old version.
    private readonly clientVersion = '',
  ) {}

  setToken(token: string | undefined): void {
    this.token = token
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          ...(this.clientVersion ? { 'x-frc-mentor-version': this.clientVersion } : {}),
          ...(init.headers ?? {}),
        },
      })
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw error
      }
      throw new ApiError(0, 'offline', `Can't reach the FRC Mentor server at ${this.baseUrl}. Check your internet connection.`)
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
      throw new ApiError(response.status, body.error ?? 'error', body.message ?? `The server answered ${response.status}.`)
    }
    return response
  }

  private async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    return (await (await this.request(path, init)).json()) as T
  }

  signInWithGithub(githubToken: string) {
    return this.json<{ token: string; user: PublicUser }>('/api/auth/github', { method: 'POST', body: JSON.stringify({ githubToken }) })
  }

  signInForDevelopment(login: string) {
    return this.json<{ token: string; user: PublicUser }>('/api/auth/dev', { method: 'POST', body: JSON.stringify({ login }) })
  }

  me() {
    return this.json<{ user: PublicUser; costTodayUsd: number; dailyLimitUsd: number }>('/api/me')
  }

  acceptDisclosure() {
    return this.json<{ accepted: boolean }>('/api/disclosure', { method: 'POST', body: '{}' })
  }

  signOut() {
    return this.json<{ signedOut: boolean }>('/api/auth/sign-out', { method: 'POST', body: '{}' })
  }

  dashboardLink() {
    return this.json<{ url: string }>('/api/auth/dashboard-link', { method: 'POST', body: '{}' })
  }

  createConversation(workspace: string | undefined) {
    return this.json<{ id: string }>('/api/conversations', { method: 'POST', body: JSON.stringify({ workspace }) })
  }

  listConversations() {
    return this.json<{ id: string; title: string | null; updated_at: string }[]>('/api/conversations')
  }

  transcript(id: string) {
    return this.json<{ id: string; title: string | null; messages: { role: 'user' | 'assistant'; text: string; kind: string }[] }>(
      `/api/conversations/${encodeURIComponent(id)}`,
    )
  }

  /** Sends a message or tool results and yields the server's events as they arrive. */
  async *turn(conversationId: string, body: TurnBody, signal: AbortSignal): AsyncGenerator<TurnEvent> {
    const response = await this.request(`/api/conversations/${encodeURIComponent(conversationId)}/turn`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    })
    if (!response.body) {
      return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffered = ''
    for (;;) {
      const { value, done } = await reader.read()
      buffered += decoder.decode(value, { stream: !done })
      let newline: number
      while ((newline = buffered.indexOf('\n')) !== -1) {
        const line = buffered.slice(0, newline).trim()
        buffered = buffered.slice(newline + 1)
        if (line) {
          yield JSON.parse(line) as TurnEvent
        }
      }
      if (done) {
        break
      }
    }
  }
}
