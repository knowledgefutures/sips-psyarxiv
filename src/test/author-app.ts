import type { DatabaseSync } from 'node:sqlite'

import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { Hono } from 'hono'

import type { AppEnv } from '../worker/env'
import { serveFile } from '../worker/files'
import { HttpError } from '../worker/http'
import { moderationRoutes } from '../worker/routes/moderation'
import { submissionRoutes } from '../worker/routes/submissions'
import { setStorageForTests } from '../worker/storage'
import { createTestD1 } from './d1-sqlite'

/**
 * The author and moderation routes over a test database and in-memory files, signed in as whoever
 * `call` names. ORCID, ROR and the rest of the network answer 503.
 */
export function authorApp() {
  const { d1, sqlite } = createTestD1()
  setStorageForTests(memoryStorage())
  globalThis.fetch = async () => new Response('offline', { status: 503 })
  Object.assign(globalThis, {
    caches: {
      default: { match: async () => undefined, put: async () => {}, delete: async () => true },
    },
  })
  const addUser = (id: string, role = 'author') =>
    sqlite
      .prepare(
        `INSERT INTO users (id, email, name, role, orcid, orcid_verified, created_at)
         VALUES (?, ?, ?, ?, ?, 1, '2026-01-01 00:00:00')`,
      )
      .run(id, `${id}@account.org`, id, role, `0000-0000-0000-${id.padStart(4, '0').slice(0, 4)}`)
  sqlite.exec(`
    INSERT INTO subjects (id, name) VALUES ('sj', 'Subject');
    INSERT INTO licenses (id, name, selectable) VALUES ('cc-by-4.0', 'CC BY 4.0', 1);
  `)
  const env = {
    DB: d1,
    APP_URL: 'http://localhost',
    EMAIL_TRANSPORT: 'log',
    EMAIL_FROM: 'x@x.org',
    DOI_PREFIX: '10.21428',
  }
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    const user = sqlite
      .prepare(
        `SELECT id, email, name, role, orcid, orcid_verified AS orcidVerified, status,
           created_at AS createdAt, given_name AS givenName, family_name AS familyName, affiliation
         FROM users WHERE id = ?`,
      )
      .get(c.req.header('x-user') ?? '')
    if (user) c.set('user', user as never)
    return next()
  })
  app.route('/api/submissions', submissionRoutes)
  app.route('/api/moderation', moderationRoutes)
  app.get('/files/:hash/:name?', serveFile)
  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message, ...e.extra }, e.status)
    throw e
  })
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void p.catch(() => {}),
    passThroughOnException() {},
  }
  const call = async (user: string, method: string, path: string, body?: unknown) => {
    const form = body instanceof FormData
    const res = await app.request(
      `http://localhost${path}`,
      {
        method,
        headers: { 'x-user': user, ...(form ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
      },
      env as never,
      ctx as never,
    )
    const text = await res.text()
    const json = /json/.test(res.headers.get('Content-Type') ?? '') ? JSON.parse(text) : null
    return { status: res.status, json, text, headers: res.headers }
  }
  const upload = (
    user: string,
    id: string,
    bytes: string,
    name = 'm.pdf',
    type = 'application/pdf',
  ) => {
    const form = new FormData()
    form.set('file', new File([bytes], name, { type }))
    return call(user, 'POST', `/api/submissions/${id}/file`, form)
  }
  /** Give a draft everything submitting asks for. */
  const complete = async (user: string, id: string, title: string) => {
    await upload(user, id, `%PDF-1.7 ${title}`)
    await call(user, 'PATCH', `/api/submissions/${id}`, {
      title,
      abstract: 'What the paper says. '.repeat(20),
      licenseId: 'cc-by-4.0',
      hasCoi: false,
      dataStatus: 'no',
      preregStatus: 'no',
      materialsStatus: 'no',
    })
    await call(user, 'PUT', `/api/submissions/${id}/subjects`, { subjectIds: ['sj'] })
  }
  const submit = async (user: string, id: string, action = 'submit') => {
    const set = (await call(user, 'GET', '/api/submissions/declarations')).json
    return call(user, 'POST', `/api/submissions/${id}/${action}`, {
      declarations: { setId: set.id, answers: set.statements.map(() => true) },
    })
  }
  /** Open a submission as a moderator, and accept what it showed. */
  const accept = async (id: string) => {
    const seen = (await call('mod', 'GET', `/api/moderation/submissions/${id}`)).json
    return call('mod', 'POST', `/api/moderation/submissions/${id}/decision`, {
      action: 'accept',
      message: 'Accepted',
      contentKey: seen.contentKey,
    })
  }
  addUser('mod', 'moderator')
  return { call, upload, complete, submit, accept, addUser, sqlite: sqlite as DatabaseSync, d1 }
}
