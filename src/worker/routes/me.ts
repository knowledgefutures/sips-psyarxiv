/** Signed-in account: profile (ORCID, affiliation, languages). Name and email come from KF. */
import { eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { normalizeOrcid } from '~/shared/orcid'
import { isAdmin } from '~/shared/roles'
import { LANGUAGE_CODES } from '~/shared/submission'

import { listBetaUpdates } from '../beta-updates'
import { db } from '../db'
import type { AppEnv, UserRow } from '../env'
import { HttpError, now, readBody } from '../http'
import { requireUser } from '../middleware'
import { files } from '../storage'
import { fillOwnOrcid } from '../submissions/orcid'
import { orcidAuthor } from '../submissions/people'

const FeedbackBody = z.object({
  path: z.string().trim().min(1).max(500),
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

    // An ORCID from the person's ORCID login is theirs by proof; the form can't replace it.
    if (body.orcid !== undefined && user.orcidVerified && (body.orcid ?? null) !== user.orcid) {
      throw new HttpError(
        400,
        'Your ORCID iD comes from your ORCID login on Knowledge Futures, so it can’t be changed here.',
      )
    }
    if (body.orcid !== undefined && !user.orcidVerified) {
      if (body.orcid === null || !body.orcid.trim()) {
        patch.orcid = null
      } else {
        const id = normalizeOrcid(body.orcid)
        if (!id) {
          throw new HttpError(
            422,
            'That ORCID iD is not valid. Check the 16 digits, e.g. 0000-0002-1825-0097.',
          )
        }
        patch.orcid = id
      }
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
    if (patch.orcid) {
      const rec = await orcidAuthor(patch.orcid, 2500)
      const names = rec.familyName
        ? { givenName: rec.givenName ?? null, familyName: rec.familyName }
        : null
      await fillOwnOrcid(c.env.DB, user.id, patch.orcid, undefined, names)
    }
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

  /** A beta tester's note on a page; admins review them under Staff, Feedback. */
  .post('/feedback', async (c) => {
    const user = c.get('user')
    if (!user.betaTester && !isAdmin(user.role)) {
      throw new HttpError(403, 'Only people who can submit feedback can send it.')
    }
    const body = await readBody(c, FeedbackBody)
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
        userId: user.id,
        path: body.path,
        selector: body.selector ?? null,
        elementText: body.elementText?.trim() || null,
        note: body.note,
        viewport: body.viewport ?? null,
        look: body.look ?? null,
      })
      .returning({ id: schema.feedback.id, number: schema.feedback.number })
    return c.json({ id: row!.id, number: row!.number }, 201)
  })
