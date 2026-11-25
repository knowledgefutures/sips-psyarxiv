/**
 * Admins viewing the site as another person, read only (beta feedback #150): to see someone's
 * submissions, My preprints and drafts as they do, when helping them.
 *
 * A signed cookie names the person; it means something only on an admin's own session, so a
 * copied cookie does nothing for anyone else. While it is set, `user` is that person and `viewer`
 * the admin, and every write is refused except stopping. Starting and stopping are events on the
 * person's record, with the admin as actor.
 */
import { eq } from 'drizzle-orm'
import type { MiddlewareHandler } from 'hono'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'

import * as schema from '~/db/schema'
import { isAdmin } from '~/shared/roles'

import { db } from './db'
import type { AppContext, AppEnv } from './env'
import { logEvent } from './events'
import { HttpError } from './http'

const VIEW_AS_COOKIE = 'px_view_as'
/** Long enough to look around, short enough that a forgotten one ends by itself. */
const VIEW_AS_SECONDS = 2 * 60 * 60
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
/** Writes allowed while viewing: stopping, and the page-view counter, which names nobody. */
const ALLOWED = new Set(['DELETE /api/view-as', 'POST /api/usage'])

function secret(c: AppContext): string {
  const s = c.env.SESSION_SECRET
  if (!s) throw new Error('SESSION_SECRET is not set.')
  return s
}

/** Swap in the viewed person for an admin who set it. After `loadUser`. */
export const viewAs: MiddlewareHandler<AppEnv> = async (c, next) => {
  const admin = c.get('user')
  if (!admin || !isAdmin(admin.role) || admin.status === 'blocked') return next()
  const targetId = await getSignedCookie(c, secret(c), VIEW_AS_COOKIE)
  if (!targetId) return next()
  const [target] = await db(c).select().from(schema.users).where(eq(schema.users.id, targetId))
  if (!target || target.id === admin.id) return next()
  c.set('viewer', admin)
  c.set('user', target)
  if (WRITES.has(c.req.method) && !ALLOWED.has(`${c.req.method} ${c.req.path}`)) {
    throw new HttpError(
      403,
      `You are viewing PsyArXiv as ${target.name}, read only. Stop viewing as them to make changes.`,
    )
  }
  return next()
}

export async function startViewAs(c: AppContext, targetId: string): Promise<void> {
  const admin = c.get('user')
  if (c.get('viewer')) throw new HttpError(409, 'Stop viewing as someone else first.')
  const [target] = await db(c).select().from(schema.users).where(eq(schema.users.id, targetId))
  if (!target) throw new HttpError(404, 'No such person')
  if (target.id === admin.id) throw new HttpError(400, 'That is you.')
  await setSignedCookie(c, VIEW_AS_COOKIE, target.id, secret(c), {
    httpOnly: true,
    secure: new URL(c.env.APP_URL).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: VIEW_AS_SECONDS,
  })
  await logEvent(db(c), {
    entityType: 'user',
    entityId: target.id,
    actorId: admin.id,
    kind: 'view_as_started',
  })
}

export async function stopViewAs(c: AppContext): Promise<void> {
  const viewer = c.get('viewer')
  const target = c.get('user')
  deleteCookie(c, VIEW_AS_COOKIE, { path: '/' })
  if (viewer && target) {
    await logEvent(db(c), {
      entityType: 'user',
      entityId: target.id,
      actorId: viewer.id,
      kind: 'view_as_stopped',
    })
  }
}
