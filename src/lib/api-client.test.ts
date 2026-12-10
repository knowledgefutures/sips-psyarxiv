import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError, retryDelay, shouldRetry } from './api-client'

function answer(body: string, init: ResponseInit) {
  vi.stubGlobal('fetch', async () => new Response(body, init))
}
afterEach(() => vi.unstubAllGlobals())

describe('api', () => {
  it('turns the edge rate limit into a plain sentence with its wait', async () => {
    answer('error code: 1015', {
      status: 429,
      headers: { 'Content-Type': 'text/plain', 'Retry-After': '4' },
    })
    const err = (await api('/api/v1/news').catch((e: unknown) => e)) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.statusCode).toBe(429)
    expect(err.message).toMatch(/busy/)
    expect(err.retryAfter).toBe(4)
  })

  it('never shows a parser message for a success that is not JSON', async () => {
    answer('<!doctype html><html></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    })
    const err = (await api('/api/v1/news').catch((e: unknown) => e)) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.message).not.toMatch(/JSON|unexpected/i)
    expect(err.detail).toMatch(/not JSON/)
  })

  it("keeps the server's own error message", async () => {
    answer(JSON.stringify({ error: 'No such post' }), { status: 404 })
    await expect(api('/api/v1/news/x')).rejects.toMatchObject({
      statusCode: 404,
      message: 'No such post',
    })
  })
})

describe('retries', () => {
  const err = (status: number, retryAfter?: number) =>
    new ApiError(status, 'x', undefined, undefined, retryAfter)

  it('waits out a 429 up to three times, as long as the server asks', () => {
    expect(shouldRetry(2, err(429))).toBe(true)
    expect(shouldRetry(3, err(429))).toBe(false)
    // As long as the server asks (ten seconds at most), and up to half as long again.
    const asked = retryDelay(0, err(429, 4))
    expect(asked).toBeGreaterThanOrEqual(4000)
    expect(asked).toBeLessThanOrEqual(6000)
    const capped = retryDelay(0, err(429, 60))
    expect(capped).toBeGreaterThanOrEqual(10_000)
    expect(capped).toBeLessThanOrEqual(15_000)
  })

  it('tries a server or network failure once more, and a 4xx never', () => {
    expect(shouldRetry(0, err(500))).toBe(true)
    expect(shouldRetry(1, err(500))).toBe(false)
    expect(shouldRetry(0, err(0))).toBe(true)
    expect(shouldRetry(0, err(404))).toBe(false)
    expect(shouldRetry(0, err(400))).toBe(false)
  })

  it('waits a few seconds before trying a server failure again', () => {
    const d = retryDelay(0, err(503))
    expect(d).toBeGreaterThanOrEqual(3000)
    expect(d).toBeLessThanOrEqual(4500)
    expect(retryDelay(0, new Error('network'))).toBeLessThanOrEqual(1500)
  })
})
