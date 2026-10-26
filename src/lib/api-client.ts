/**
 * Client-side API helper.
 *
 * All dashboard actions go through this — no form submissions
 * that reload the page. Handles JSON request/response + errors.
 */

export class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    /** For an unexpected server error: a reference in the Worker's log and a short cause. */
    public ref?: string,
    public detail?: string,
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

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {} } = options

  const fetchOptions: RequestInit = {
    method,
    credentials: 'include',
    headers: {
      ...headers,
    },
  }

  if (body !== undefined && body !== null) {
    if (body instanceof FormData) {
      fetchOptions.body = body
      // Don't set Content-Type — browser will set multipart boundary
    } else {
      fetchOptions.headers = {
        ...fetchOptions.headers,
        'Content-Type': 'application/json',
      } as Record<string, string>
      fetchOptions.body = JSON.stringify(body)
    }
  }

  const response = await fetch(path, fetchOptions).catch(() => {
    throw new ApiError(0, 'Could not reach PsyArXiv. Check your connection and try again.')
  })

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => ({}))) as Record<string, string>
    throw new ApiError(
      response.status,
      errorBody.error ??
        (response.status >= 500
          ? 'Something went wrong on our side. Please try again.'
          : `The request failed (${response.status}).`),
      errorBody.ref,
      errorBody.detail ?? (errorBody.error ? undefined : `HTTP ${response.status}`),
    )
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

/** Convenience wrappers */
export const apiGet = <T = unknown>(path: string) => api<T>(path)
export const apiPost = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body })
export const apiPut = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: 'PUT', body })
export const apiDelete = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' })

/**
 * Show a toast notification.
 * Creates a lightweight ephemeral element — no library needed.
 */
export function toast(message: string, type: 'success' | 'error' | 'info' = 'info') {
  const container = document.getElementById('toast-container') ?? createToastContainer()

  const el = document.createElement('div')
  el.className = `alert alert-${type} shadow-lg mb-2 animate-in`
  el.textContent = message
  el.style.cssText = 'animation: slideIn 0.2s ease; max-width: 400px; cursor: pointer;'
  el.addEventListener('click', () => el.remove())

  container.appendChild(el)
  setTimeout(() => el.remove(), 4000)
}

function createToastContainer(): HTMLElement {
  const el = document.createElement('div')
  el.id = 'toast-container'
  el.style.cssText =
    'position: fixed; top: 1rem; right: 1rem; z-index: 9999; display: flex; flex-direction: column; align-items: flex-end;'
  document.body.appendChild(el)

  // Add slide-in animation
  const style = document.createElement('style')
  style.textContent = `@keyframes slideIn { from { opacity: 0; transform: translateX(1rem); } to { opacity: 1; transform: translateX(0); } }`
  document.head.appendChild(style)

  return el
}
