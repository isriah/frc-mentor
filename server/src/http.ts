export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

export function errorResponse(error: HttpError): Response {
  return json({ error: error.code, message: error.message }, error.status)
}

const MAX_BODY_BYTES = 2_000_000

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'too_large', 'That request is too large.')
  }
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'too_large', 'That request is too large.')
  }
  try {
    const value: unknown = JSON.parse(text || '{}')
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('not an object')
    }
    return value as T
  } catch {
    throw new HttpError(400, 'bad_json', 'The request body must be a JSON object.')
  }
}

export function optionalString(value: unknown, max: number): string | undefined {
  return typeof value === 'string' ? value.slice(0, max) : undefined
}
