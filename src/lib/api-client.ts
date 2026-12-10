/**
 * Every request the SPA makes to the Worker's JSON API, and the error it throws: an `ApiError`
 * with the status and a sentence fit to show the reader.
 */

export class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    /** For an unexpected server error: a reference in the Worker's log and a short cause. */
    public ref?: string,
    public detail?: string,
    /** Seconds the server asked us to wait (`Retry-After`), on a 429 or 503. */
    public retryAfter?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

interface RequestOptions {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

/**
 * The body as JSON, or undefined when it isn't JSON. Not every answer comes from the Worker: the
 * edge's rate limit (429) and its error pages are plain text or HTML, and `response.json()` would
 * show the reader a parser's message.
 */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '')
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const n = Number(response.headers.get('Retry-After'))
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function failureMessage(status: number): string {
  if (status === 429) return 'PsyArXiv is busy right now. Please wait a few seconds and try again.'
  if (status >= 500) return 'Something went wrong on our side. Please try again.'
  return `The request failed (${status}).`
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {} } = options
  const init: RequestInit = { method, credentials: 'include', headers: { ...headers } }
  if (body instanceof FormData) {
    // No Content-Type: the browser sets the multipart boundary.
    init.body = body
  } else if (body !== undefined && body !== null) {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  const response = await fetch(path, init).catch(() => {
    throw new ApiError(0, 'Could not reach PsyArXiv. Check your connection and try again.')
  })
  if (response.status === 204) return undefined as T

  const data = await readJson(response)
  if (!response.ok) {
    const err = (data ?? {}) as Record<string, string | undefined>
    throw new ApiError(
      response.status,
      err.error ?? failureMessage(response.status),
      err.ref,
      err.detail ?? (err.error ? undefined : `HTTP ${response.status}`),
      retryAfterSeconds(response),
    )
  }
  if (data === undefined) {
    throw new ApiError(
      response.status,
      'Something went wrong loading this page. Please try again.',
      undefined,
      `HTTP ${response.status}, not JSON (${response.headers.get('Content-Type') ?? 'no type'})`,
    )
  }
  return data as T
}

/** How long a server failure waits before its one retry (doubled on any later one). */
const SERVER_RETRY_MS = 3000

/**
 * React Query's retry rule for every query: a rate-limited request (429) waits as long as the
 * server asks and tries again, up to three times, so a reader who clicks quickly sees a short
 * wait rather than an error; a failure on our side or of the network is tried once more; any
 * other 4xx is final.
 */
export function shouldRetry(failures: number, error: unknown): boolean {
  if (!(error instanceof ApiError)) return failures < 1
  if (error.statusCode === 429) return failures < 3
  return (error.statusCode === 0 || error.statusCode >= 500) && failures < 1
}

export function retryDelay(failures: number, error: unknown): number {
  // A server failure waits a few seconds: D1's "overloaded" is a ten-second budget, and an
  // immediate retry from every page that failed only adds to it (2026-12-07, 06:56 and 10:18).
  const base = error instanceof ApiError && error.statusCode >= 500 ? SERVER_RETRY_MS : 1000
  const wait =
    error instanceof ApiError && error.retryAfter
      ? Math.min(error.retryAfter, 10) * 1000
      : Math.min(base * 2 ** failures, 10_000)
  // Up to half as long again, so the tabs behind one address don't all come back at once.
  return Math.round(wait * (1 + Math.random() * 0.5))
}

/** Convenience wrappers */
export const apiGet = <T = unknown>(path: string) => api<T>(path)
export const apiPost = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body })
