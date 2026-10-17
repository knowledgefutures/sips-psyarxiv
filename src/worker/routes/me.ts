/** Signed-in account: profile (ORCID, affiliation, languages). Name and email come from KF. */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { normalizeOrcid } from '~/shared/orcid'
import { LANGUAGE_CODES } from '~/shared/submission'

import { db } from '../db'
import type { AppEnv, UserRow } from '../env'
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

    if (body.orcid !== undefined) {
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
    const [fresh] = await d.select().from(schema.users).where(eq(schema.users.id, user.id))
    return c.json(profile(fresh!))
  })
