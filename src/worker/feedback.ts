/**
 * Beta feedback notes, and the relay that keeps them in one list.
 *
 * A note is filed where it was written, unless the site relays: staging (`FEEDBACK_RELAY_URL`,
 * production's address) files every note in production's list, under the production account
 * with the same email, `site` saying where it was left. Production decides who may file: its own
 * testers and admins, so testers need no setup on staging.
 *
 * No secret is shared. Production trusts staging's server, reached at the address in its own
 * config (`FEEDBACK_RELAY_FROM`), and nothing else:
 *
 *   1. Staging keeps the note in `feedback_outbox` under a random one-time token (256 bits;
 *      only its SHA-256 is stored) and POSTs just the token to production.
 *   2. Production fetches the note from `FEEDBACK_RELAY_FROM` + RELAY_PATH/<token>. Whoever
 *      posted the token, the note comes from staging's server or not at all.
 *   3. Staging hands the note over once (an atomic DELETE … RETURNING), only within
 *      OUTBOX_TTL, and drops what is left either way when production answers.
 *
 * The writer's email is the signed-in staging account's, from KF sign-in, never the request.
 * Production validates every field again, and the note only ever becomes a feedback row.
 */
import { sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { isAdmin } from '~/shared/roles'

import { db } from './db'
import type { AppEnv, UserRow, WorkerEnv } from './env'
import { HttpError, readBody } from './http'
import { files } from './storage'

export const FeedbackBody = z.object({
  /** A path on this site: never `//host` or `/\host`, which browsers read as another site. */
  path: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .regex(/^\/(?![/\\])/, 'path must be a path on this site'),
  selector: z.string().max(1000).nullable().optional(),
  elementText: z.string().max(500).nullable().optional(),
  note: z.string().trim().min(1).max(5000),
  viewport: z.string().max(40).nullable().optional(),
  look: z.string().max(40).nullable().optional(),
  /** A JPEG of the window as the tester saw it, as a data URL (about 4 MB at most). */
  screenshot: z
    .string()
    .max(5_500_000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
    .nullable()
    .optional(),
})
export type FeedbackInput = z.infer<typeof FeedbackBody>

/** What staging's outbox hands production: the note and the writer's email. */
const OutboxNote = FeedbackBody.extend({ email: z.string().trim().email().max(320) })

/** Where production takes tokens (POST), and staging hands notes over (GET …/<token>). */
export const RELAY_PATH = '/api/feedback-relay'

/** 32 random bytes, base64url: 43 characters. Checked before production fetches anything. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** How long a note waits in staging's outbox; production fetches it within the same request. */
const OUTBOX_TTL = '-2 minutes'

export function canFileFeedback(user: Pick<UserRow, 'betaTester' | 'role'>): boolean {
  return !!user.betaTester || isAdmin(user.role)
}

/** Stores a note (and its screenshot) in this site's list. `site` is null for a note left here. */
export async function fileFeedback(
  c: { env: WorkerEnv },
  userId: string,
  body: FeedbackInput,
  site: string | null,
): Promise<{ id: string; number: number | null }> {
  const id = crypto.randomUUID()
  let screenshotKey: string | null = null
  if (body.screenshot) {
    const bytes = Uint8Array.from(atob(body.screenshot.split(',')[1]!), (ch) => ch.charCodeAt(0))
    screenshotKey = `feedback/${id}.jpg`
    await files(c.env).put(screenshotKey, bytes, { contentType: 'image/jpeg' })
  }
  const [row] = await db(c)
    .insert(schema.feedback)
    .values({
      id,
      // The next number, taken inside the insert so two notes at once can't share one.
      number: sql`(SELECT coalesce(max(number), 0) + 1 FROM feedback)`,
      screenshotKey,
      userId,
      path: body.path,
      selector: body.selector ?? null,
      elementText: body.elementText?.trim() || null,
      note: body.note,
      viewport: body.viewport ?? null,
      look: body.look ?? null,
      site,
    })
    .returning({ id: schema.feedback.id, number: schema.feedback.number })
  return row!
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The outbox's screenshot for a token's hash, in staging's file store. */
const screenshotKeyOf = (hash: string) => `feedback-outbox/${hash}.txt`

const host = (url: string) => new URL(url).host

/**
 * Staging: puts the note in the outbox, has production collect it, and answers with production's
 * number. The outbox entry is gone afterwards whatever happened.
 */
export async function relayFeedback(
  env: WorkerEnv,
  user: Pick<UserRow, 'id' | 'email'>,
  body: FeedbackInput,
): Promise<{ id: string; number: number | null }> {
  const to = env.FEEDBACK_RELAY_URL!.replace(/\/+$/, '')
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const hash = await sha256(token)
  const { screenshot, ...note } = body
  // Old entries a crash left behind, so the outbox never grows.
  await env.DB.prepare(
    `DELETE FROM feedback_outbox WHERE created_at <= datetime('now', '${OUTBOX_TTL}')`,
  ).run()
  await env.DB.prepare(
    `INSERT INTO feedback_outbox (token_hash, user_id, email, body, has_screenshot)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(hash, user.id, user.email, JSON.stringify(note), screenshot ? 1 : 0)
    .run()
  try {
    if (screenshot) {
      await files(env).put(screenshotKeyOf(hash), screenshot, { contentType: 'text/plain' })
    }
    let res: Response
    try {
      res = await fetch(`${to}${RELAY_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        redirect: 'manual', // a redirect is a 3xx here, refused as not ok: nothing is followed
        signal: AbortSignal.timeout(30_000),
      })
    } catch {
      throw new HttpError(502, `Couldn’t reach ${host(to)} to file the note. Try again.`)
    }
    const out = (await res.json().catch(() => null)) as {
      id?: unknown
      number?: unknown
      error?: unknown
    } | null
    if (!res.ok || typeof out?.id !== 'string') {
      const said = typeof out?.error === 'string' ? out.error.slice(0, 300) : null
      throw new HttpError(
        res.status === 403 ? 403 : 502,
        said ?? `${host(to)} didn’t take the note.`,
      )
    }
    return { id: out.id, number: typeof out.number === 'number' ? out.number : null }
  } finally {
    await env.DB.prepare('DELETE FROM feedback_outbox WHERE token_hash = ?').bind(hash).run()
    if (screenshot) await files(env).delete(screenshotKeyOf(hash))
  }
}

/** Staging: hands a waiting note to production, once. Only while this site relays. */
export async function handOverFeedback(c: Context<AppEnv>): Promise<Response> {
  const token = c.req.param('token') ?? ''
  if (!c.env.FEEDBACK_RELAY_URL || !TOKEN.test(token)) throw new HttpError(404, 'Not found')
  const hash = await sha256(token)
  const row = await c.env.DB.prepare(
    `DELETE FROM feedback_outbox
     WHERE token_hash = ? AND created_at > datetime('now', '${OUTBOX_TTL}')
     RETURNING email, body, has_screenshot AS hasScreenshot`,
  )
    .bind(hash)
    .first<{ email: string; body: string; hasScreenshot: number }>()
  if (!row) throw new HttpError(404, 'Not found')
  let screenshot: string | null = null
  if (row.hasScreenshot) {
    const obj = await files(c.env).get(screenshotKeyOf(hash))
    screenshot = obj ? await obj.text() : null
    await files(c.env).delete(screenshotKeyOf(hash))
  }
  return c.json({ ...(JSON.parse(row.body) as object), email: row.email, screenshot }, 200, {
    'Cache-Control': 'no-store',
  })
}

/**
 * Production: collects a note from staging by its token and files it under the account with
 * the writer's email, if that account may leave feedback here. Only while this site takes them.
 */
export async function receiveRelayedFeedback(c: Context<AppEnv>): Promise<Response> {
  const from = c.env.FEEDBACK_RELAY_FROM?.replace(/\/+$/, '')
  if (!from) throw new HttpError(404, 'Not found')
  const { token } = await readBody(c, z.object({ token: z.string().regex(TOKEN) }))
  let res: Response
  try {
    res = await fetch(`${from}${RELAY_PATH}/${token}`, {
      headers: { Accept: 'application/json' },
      redirect: 'manual', // a redirect is a 3xx here, refused as not ok: nothing is followed
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new HttpError(502, `Couldn’t collect the note from ${host(from)}. Try again.`)
  }
  if (!res.ok) throw new HttpError(400, `No note is waiting on ${host(from)} for that token.`)
  const parsed = OutboxNote.safeParse(await res.json().catch(() => null))
  if (!parsed.success) throw new HttpError(422, 'The note didn’t pass the checks.')
  const { email, ...body } = parsed.data
  const user = await c.env.DB.prepare(
    `SELECT id, role, beta_tester AS betaTester FROM users
     WHERE lower(email) = lower(?) AND status != 'blocked'`,
  )
    .bind(email)
    .first<{ id: string; role: UserRow['role']; betaTester: number | boolean | null }>()
  if (!user || !canFileFeedback({ role: user.role, betaTester: !!user.betaTester })) {
    throw new HttpError(
      403,
      `Feedback is filed on ${host(c.env.APP_URL)}, where ${email} isn’t set up to leave it. Ask a PsyArXiv admin to add you as a tester.`,
    )
  }
  const row = await fileFeedback(c, user.id, body, new URL(from).origin)
  return c.json(row, 201)
}
