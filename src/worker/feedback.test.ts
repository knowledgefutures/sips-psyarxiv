// @vitest-environment node
/**
 * Staging's feedback notes, filed in production's list: production collects each note from
 * staging's server by a one-time token, so nothing but staging can put a note there.
 */
import type { DatabaseSync } from 'node:sqlite'

import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { decodeRelayedNote, encodeRelayedNote, notePageUrl } from '~/lib/relayed-note'

import { createTestD1 } from '../test/d1-sqlite'
import type { AppEnv, WorkerEnv } from './env'
import {
  FeedbackBody,
  handOverFeedback,
  RELAY_PATH,
  receiveRelayedFeedback,
  relayFeedback,
} from './feedback'
import { HttpError } from './http'
import { setStorageForTests } from './storage'

const PROD = 'https://next.psyarxiv.org'
const STAGING = 'https://staging-sips-psyarxiv.kfutures.org'
const SHOT = `data:image/jpeg;base64,${btoa('jpeg bytes')}`
const TOKEN = 'a'.repeat(43)
const note = { path: '/submit?step=review', note: 'The button is hard to find.', selector: 'main' }

let prodSql: DatabaseSync
let stagingSql: DatabaseSync
let prodEnv: WorkerEnv
let stagingEnv: WorkerEnv
let store: ReturnType<typeof memoryStorage>

const app = () =>
  new Hono<AppEnv>()
    .post(RELAY_PATH, receiveRelayedFeedback)
    .get(`${RELAY_PATH}/:token`, handOverFeedback)
    .onError((err, c) =>
      err instanceof HttpError ? c.json({ error: err.message }, err.status) : c.json({}, 500),
    )

/** Routes the Workers' fetches to each other's handlers, unless `override` answers first. */
function wire(override?: (url: string, init?: RequestInit) => Response | undefined) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const hit = override?.(url, init)
    if (hit) return hit
    const u = new URL(url)
    if (u.origin === PROD) return app().request(u.pathname, init, prodEnv)
    if (u.origin === STAGING) return app().request(u.pathname, init, stagingEnv)
    throw new Error(`unexpected fetch ${url}`)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const tokenPost = (token: unknown) =>
  app().request(
    RELAY_PATH,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    },
    prodEnv,
  )

const handOver = (token: string) => app().request(`${RELAY_PATH}/${token}`, {}, stagingEnv)

const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

const outbox = () => stagingSql.prepare('SELECT count(*) AS n FROM feedback_outbox').get()
const filed = () =>
  prodSql.prepare('SELECT user_id, path, site, screenshot_key FROM feedback').all() as {
    user_id: string
    path: string
    site: string
    screenshot_key: string | null
  }[]
const waiting = async () => (await store.list({ prefix: 'feedback-outbox/' })).objects

beforeEach(() => {
  let prodD1: D1Database
  let stagingD1: D1Database
  ;({ d1: prodD1, sqlite: prodSql } = createTestD1())
  ;({ d1: stagingD1, sqlite: stagingSql } = createTestD1())
  prodEnv = { DB: prodD1, APP_URL: PROD, FEEDBACK_RELAY_FROM: STAGING } as unknown as WorkerEnv
  stagingEnv = {
    DB: stagingD1,
    APP_URL: STAGING,
    FEEDBACK_RELAY_URL: `${PROD}/`,
  } as unknown as WorkerEnv
  store = memoryStorage()
  setStorageForTests(store)
  prodSql.exec(`INSERT INTO users (id, email, name, role, beta_tester) VALUES
    ('tester', 'Helena@Example.org', 'Helena', 'author', 1),
    ('reader', 'reader@example.org', 'Reader', 'author', 0),
    ('blocked', 'blocked@example.org', 'Blocked', 'admin', 0)`)
  prodSql.exec(`UPDATE users SET status = 'blocked' WHERE id = 'blocked'`)
})

afterEach(() => {
  setStorageForTests(undefined)
  vi.unstubAllGlobals()
})

describe('the relay, end to end', () => {
  it('files a tester’s note in production’s list, with staging as its site', async () => {
    const fetch = wire()
    const out = await relayFeedback(
      stagingEnv,
      { id: 'staging-helena', email: 'helena@example.org' },
      { ...note, screenshot: SHOT },
    )
    expect(out.number).toBe(1)
    const [row] = filed()
    expect(row).toMatchObject({ user_id: 'tester', path: note.path, site: STAGING })
    const shot = await store.get(row!.screenshot_key!)
    expect(new TextDecoder().decode(await new Response(shot!.body).arrayBuffer())).toBe(
      'jpeg bytes',
    )
    // Staging sent production only a token; production fetched the note from staging.
    const [postUrl, postInit] = fetch.mock.calls[0]!
    expect(postUrl).toBe(`${PROD}${RELAY_PATH}`)
    expect(Object.keys(JSON.parse(postInit!.body as string))).toEqual(['token'])
    expect(fetch.mock.calls[1]![0]).toMatch(
      new RegExp(`^${STAGING}${RELAY_PATH}/[A-Za-z0-9_-]{43}$`),
    )
    expect(fetch.mock.calls[1]![1]).toMatchObject({ redirect: 'manual' })
    // Nothing is left waiting on staging.
    expect(outbox()).toEqual({ n: 0 })
    expect(await waiting()).toEqual([])
  })

  it('passes on production’s refusal and still empties the outbox', async () => {
    wire()
    await expect(
      relayFeedback(
        stagingEnv,
        { id: 's', email: 'reader@example.org' },
        { ...note, screenshot: SHOT },
      ),
    ).rejects.toMatchObject({ status: 403, message: expect.stringContaining('next.psyarxiv.org') })
    expect(filed()).toEqual([])
    expect(outbox()).toEqual({ n: 0 })
    expect(await waiting()).toEqual([])
  })

  it('refuses unknown and blocked accounts too', async () => {
    wire()
    for (const email of ['nobody@example.org', 'blocked@example.org']) {
      await expect(relayFeedback(stagingEnv, { id: 's', email }, note)).rejects.toMatchObject({
        status: 403,
      })
    }
    expect(filed()).toEqual([])
  })

  it('empties the outbox when production can’t be reached', async () => {
    wire((url) => {
      if (url.startsWith(PROD)) throw new TypeError('network down')
      return undefined
    })
    await expect(
      relayFeedback(
        stagingEnv,
        { id: 's', email: 'helena@example.org' },
        { ...note, screenshot: SHOT },
      ),
    ).rejects.toMatchObject({ status: 502 })
    expect(outbox()).toEqual({ n: 0 })
    expect(await waiting()).toEqual([])
  })
})

describe('production, collecting', () => {
  it('fetches from its configured staging address only, and files the site it knows', async () => {
    const fetch = wire(() =>
      Response.json({ ...note, email: 'helena@example.org', site: 'https://evil.example' }),
    )
    expect((await tokenPost(TOKEN)).status).toBe(201)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]![0]).toBe(`${STAGING}${RELAY_PATH}/${TOKEN}`)
    expect(filed()).toEqual([expect.objectContaining({ site: STAGING })])
  })

  it('never fetches for a malformed token, or when it isn’t set up to collect', async () => {
    const fetch = wire()
    for (const token of ['short', `${'a'.repeat(42)}/`, '../../../evil', 42, null]) {
      expect((await tokenPost(token)).status).toBe(422)
    }
    delete prodEnv.FEEDBACK_RELAY_FROM
    expect((await tokenPost(TOKEN)).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('files nothing for a token staging doesn’t hold', async () => {
    wire()
    expect((await tokenPost(TOKEN)).status).toBe(400)
    expect(filed()).toEqual([])
  })

  it('follows no redirect from staging', async () => {
    wire(() => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }))
    expect((await tokenPost(TOKEN)).status).toBe(400)
    expect(filed()).toEqual([])
  })

  it('checks every field again', async () => {
    for (const bad of [
      { ...note, path: '//evil.example/x' },
      { ...note, path: '/\\evil.example' },
      { ...note, path: 'javascript:alert(1)' },
      { ...note, screenshot: 'data:text/html;base64,PHNjcmlwdD4=' },
      { ...note, note: 'x'.repeat(5001) },
      { ...note, email: 'not an email' },
    ]) {
      wire(() => Response.json({ email: 'helena@example.org', ...bad }))
      expect((await tokenPost(TOKEN)).status).toBe(422)
    }
    expect(filed()).toEqual([])
  })
})

describe('staging, handing over', () => {
  const put = async (token: string, age: string) =>
    stagingSql
      .prepare(
        `INSERT INTO feedback_outbox (token_hash, user_id, email, body, created_at)
         VALUES (?, 's', 'helena@example.org', ?, datetime('now', ?))`,
      )
      .run(await sha256(token), JSON.stringify(note), age)

  it('hands a note over once', async () => {
    await put(TOKEN, '-0 seconds')
    const first = await handOver(TOKEN)
    expect(first.status).toBe(200)
    expect(first.headers.get('Cache-Control')).toBe('no-store')
    expect(await first.json()).toEqual({ ...note, email: 'helena@example.org', screenshot: null })
    expect((await handOver(TOKEN)).status).toBe(404)
  })

  it('stores only the token’s hash, so the database alone can’t collect a note', async () => {
    wire((url, init) => {
      if (!url.startsWith(PROD)) return undefined
      const { token } = JSON.parse(init!.body as string) as { token: string }
      const rows = stagingSql.prepare('SELECT token_hash FROM feedback_outbox').all()
      expect(rows).toHaveLength(1)
      expect(JSON.stringify(rows)).not.toContain(token)
      return Response.json({ error: 'stop' }, { status: 500 })
    })
    await expect(
      relayFeedback(stagingEnv, { id: 's', email: 'helena@example.org' }, note),
    ).rejects.toMatchObject({ status: 502 })
  })

  it('hands nothing over after two minutes', async () => {
    await put(TOKEN, '-3 minutes')
    expect((await handOver(TOKEN)).status).toBe(404)
  })

  it('answers nothing on a site that doesn’t relay, or for a malformed token', async () => {
    await put(TOKEN, '-0 seconds')
    delete stagingEnv.FEEDBACK_RELAY_URL
    expect((await handOver(TOKEN)).status).toBe(404)
    stagingEnv.FEEDBACK_RELAY_URL = PROD
    expect((await handOver('nope')).status).toBe(404)
  })
})

describe('the note body', () => {
  it('takes only paths on this site', () => {
    expect(FeedbackBody.safeParse(note).success).toBe(true)
    for (const path of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'submit']) {
      expect(FeedbackBody.safeParse({ ...note, path }).success).toBe(false)
    }
  })
})

describe('relayed note links', () => {
  it('carry the note to staging, so the page can outline its element', () => {
    const n = {
      id: 'n1',
      number: 12,
      path: '/submit?step=review',
      selector: 'main > h1',
      elementText: 'Déclarations',
      note: 'Hmm',
    }
    const url = notePageUrl({ ...n, site: STAGING })
    expect(url.startsWith(`${STAGING}/submit?step=review&px-note=`)).toBe(true)
    expect(decodeRelayedNote(new URL(url).searchParams.get('px-note')!)).toEqual({
      number: 12,
      selector: 'main > h1',
      elementText: 'Déclarations',
      note: 'Hmm',
    })
    expect(notePageUrl({ ...n, site: null })).toBe('/submit?step=review&px-feedback=n1')
    expect(decodeRelayedNote('not json')).toBeNull()
    expect(
      decodeRelayedNote(encodeRelayedNote({ ...n, note: 'x'.repeat(400) }))!.note,
    ).toHaveLength(301)
  })
})
