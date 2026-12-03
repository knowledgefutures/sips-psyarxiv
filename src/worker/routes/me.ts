/**
 * Signed-in account: profile (affiliation, languages). Name, email and the person's own ORCID
 * come from KF: an ORCID is connected through KF's Logins page (`/auth/connect/orcid`), never
 * typed here.
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { isAdmin } from '~/shared/roles'
import { LANGUAGE_CODES } from '~/shared/submission'

import { listBetaUpdates } from '../beta-updates'
import { db } from '../db'
import type { AppEnv, UserRow } from '../env'
import { canFileFeedback, FeedbackBody, fileFeedback, relayFeedback } from '../feedback'
import { HttpError, now, readBody } from '../http'
import { requireUser } from '../middleware'

const ProfileBody = z.object({
  orcid: z.string().max(60).nullable().optional(),
  affiliation: z.string().max(300).nullable().optional(),
  languages: z.array(z.string()).max(20).optional(),
})

function profile(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    orcid: u.orcid,
    orcidVerified: u.orcidVerified,
    osfGuid: u.osfGuid,
    affiliation: u.affiliation,
    languages: u.languages,
    createdAt: u.createdAt,
  }
}

export const meRoutes = new Hono<AppEnv>()
  .use('*', requireUser)

  .get('/', (c) => c.json(profile(c.get('user'))))

  .put('/', async (c) => {
    const body = await readBody(c, ProfileBody)
    const user = c.get('user')
    const patch: Partial<typeof schema.users.$inferInsert> = { updatedAt: now() }

    // The person's own ORCID comes only from connecting ORCID on KF (`/auth/connect/orcid`), which
    // proves it is theirs. A page loaded before the form lost its ORCID field still sends the
    // stored value; anything else is refused.
    if (body.orcid !== undefined && (body.orcid ?? null) !== user.orcid) {
      throw new HttpError(
        400,
        'Your ORCID iD comes from connecting ORCID, so it can’t be typed here. Use Connect ORCID.',
      )
    }
    if (body.affiliation !== undefined) patch.affiliation = body.affiliation?.trim() || null
    if (body.languages !== undefined) {
      const langs = [...new Set(body.languages.map((l) => l.trim().toLowerCase()))]
      const bad = langs.filter((l) => !LANGUAGE_CODES.includes(l))
      if (bad.length) throw new HttpError(422, `Unknown language code: ${bad.join(', ')}`)
      patch.languages = langs
    }

    const d = db(c)
    await d.update(schema.users).set(patch).where(eq(schema.users.id, user.id))
    const [fresh] = await d.select().from(schema.users).where(eq(schema.users.id, user.id))
    return c.json(profile(fresh!))
  })

  /** The Feedback updates page: what changed, and who flagged it. Testers and admins. */
  .get('/beta-updates', async (c) => {
    const user = c.get('user')
    if (!user.betaTester && !isAdmin(user.role)) {
      throw new HttpError(403, 'Feedback updates are open to people who can submit feedback.')
    }
    return c.json({ updates: await listBetaUpdates(c.env.DB, user.id) })
  })

  /**
   * A beta tester's note on a page; admins review them under Staff, Feedback. Staging relays it
   * to production's list, which decides who may file (feedback.ts).
   */
  .post('/feedback', async (c) => {
    const user = c.get('user')
    const body = await readBody(c, FeedbackBody)
    // view-as already refuses writes; the relay files under the account's email, so say it twice.
    if (c.get('viewer')) throw new HttpError(409, 'Stop viewing as someone else first.')
    if (c.env.FEEDBACK_RELAY_URL) {
      if (!c.get('session')?.emailVerified) {
        throw new HttpError(403, 'Verify your email address on your KF account to send feedback.')
      }
      return c.json(await relayFeedback(c.env, user, body), 201)
    }
    if (!canFileFeedback(user)) {
      throw new HttpError(403, 'Only people who can submit feedback can send it.')
    }
    return c.json(await fileFeedback(c, user.id, body, null), 201)
  })
