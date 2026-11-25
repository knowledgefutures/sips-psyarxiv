import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'

import { readReplica } from './db'
import type { AppEnv } from './env'
import { d1Session } from './middleware'

/** A D1 binding that records the constraint of each session it opens. */
function binding() {
  const opened: string[] = []
  const DB = {
    withSession: vi.fn((constraint: string) => {
      opened.push(constraint)
      return { constraint }
    }),
  }
  return { DB, opened }
}

function app() {
  const seen: { session?: unknown; replica?: unknown } = {}
  const a = new Hono<AppEnv>()
  a.use('*', d1Session)
  a.all('*', (c) => {
    seen.session = c.env.DB
    seen.replica = readReplica(c.env).DB
    return c.text('ok')
  })
  return { a, seen }
}

describe('d1Session', () => {
  it('starts an anonymous read anywhere', async () => {
    const { DB, opened } = binding()
    const { a } = app()
    await a.request('/files/abc', undefined, { DB })
    expect(opened).toEqual(['first-unconstrained', 'first-unconstrained'])
  })

  it('starts signed-in requests, writes and sign-in at the primary', async () => {
    for (const [path, init] of [
      ['/api/moderation/queue', { headers: { Cookie: 'px_session=signed.value' } }],
      ['/api/usage', { method: 'POST' }],
      ['/auth/callback', undefined],
    ] as const) {
      const { DB, opened } = binding()
      const { a } = app()
      await a.request(path, init, { DB })
      expect(opened[0], path).toBe('first-primary')
    }
  })

  it("lets a route's replica reads start their own session from the binding", async () => {
    const { DB, opened } = binding()
    const { a, seen } = app()
    await a.request('/x', { headers: { Cookie: 'px_session=v' } }, { DB })
    expect(seen.session).toEqual({ constraint: 'first-primary' })
    expect(seen.replica).toEqual({ constraint: 'first-unconstrained' })
    expect(opened).toEqual(['first-primary', 'first-unconstrained'])
  })

  it('leaves a database without sessions as it is', async () => {
    const DB = { prepare: () => null }
    const { a, seen } = app()
    await a.request('/x', undefined, { DB })
    expect(seen.session).toBe(DB)
  })
})
