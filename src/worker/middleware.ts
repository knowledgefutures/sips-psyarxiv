/**
 * The authorization boundary, as middleware.
 *
 * One copy of each rule, declared by the routes that need it. The alternative — four lines
 * of "load the post, check you may see it" at the top of every handler — is an access
 * control rule with a dozen copies, any one of which can drift without the others noticing.
 */
import { eq } from 'drizzle-orm'
import type { MiddlewareHandler } from 'hono'

import * as schema from '~/db/schema'
import { atLeast, type Role } from '~/shared/roles'

import { getSessionUser } from './auth'
import { db } from './db'
import type { AppEnv } from './env'
import { HttpError, now } from './http'

/**
 * Resolve the cookie to a `users` row, creating it on first sign-in.
 *
 * This is where identity becomes authorization. KF Auth says who you are; the row says what
 * you may do. `BOOTSTRAP_ADMIN_EMAILS` exists only so the very first deploy has someone who
 * can promote everyone else — it is checked on every sign-in so a locked-out admin can be
 * recovered by editing a var, but it can only ever *raise* a role, never lower one.
 */
export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await getSessionUser(c)
  if (!session) return next()
  c.set('session', session)

  const d = db(c)
  const email = session.email.trim().toLowerCase()

  /**
   * Resolve by KF Auth's `sub` first, then by email.
   *
   * The email fallback is not a convenience. `users.email` is unique, so a person whose
   * row was created under one `sub` and who later arrives under another — a KF account
   * remade, an ORCID sign-in where there was an emailed code, a row seeded by hand before
   * they ever signed in — used to hit the unique index, have the insert quietly do
   * nothing, and end up **signed in with no user row**: authenticated, and treated as
   * anonymous, with nothing in the logs to say so. Adopting the existing row also keeps
   * their submissions attached, which re-keying it would not.
   */
  const [byId] = await d.select().from(schema.users).where(eq(schema.users.id, session.sub))
  const existing =
    byId ?? (await d.select().from(schema.users).where(eq(schema.users.email, email)))[0]

  const bootstrapAdmins = (c.env.BOOTSTRAP_ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  const shouldBeAdmin = bootstrapAdmins.includes(email)

  if (!existing) {
    const row = {
      id: session.sub,
      email: session.email,
      name: session.name,
      role: (shouldBeAdmin ? 'admin' : 'author') as Role,
      lastSeenAt: now(),
    }
    await d.insert(schema.users).values(row).onConflictDoNothing()
    const [created] = await d.select().from(schema.users).where(eq(schema.users.id, session.sub))
    if (created) {
      c.set('user', created)
    } else {
      // Nothing by id, nothing by email, and the insert still did not land. Something is
      // wrong with the row rather than with this request; say so instead of serving the
      // page as though nobody is signed in.
      console.error('[auth] could not create or find a user row', { sub: session.sub, email })
      throw new HttpError(500, 'Your account could not be loaded. Try again in a moment.')
    }
    return next()
  }

  // Keep name/email in step with KF Auth, and honour the bootstrap list upward only.
  // Write only when something changed or an hour has passed: this runs on every signed-in API
  // call, and a D1 write per page view is the most expensive thing a request can do.
  const promote = shouldBeAdmin && !atLeast(existing.role, 'admin')
  const seenRecently =
    existing.lastSeenAt != null &&
    Date.now() - new Date(existing.lastSeenAt.replace(' ', 'T') + 'Z').getTime() < 3_600_000
  if (
    promote ||
    !seenRecently ||
    existing.email !== session.email ||
    existing.name !== session.name
  ) {
    await d
      .update(schema.users)
      .set({
        email: session.email,
        name: session.name,
        lastSeenAt: now(),
        ...(promote ? { role: 'admin' as Role } : {}),
      })
      .where(eq(schema.users.id, existing.id))
  }

  c.set('user', promote ? { ...existing, role: 'admin' as Role } : existing)
  return next()
}

/** Any signed-in, non-blocked account. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user) throw new HttpError(401, 'Sign in to continue')
  if (user.status === 'blocked') throw new HttpError(403, 'This account has been blocked')
  return next()
}

/**
 * Require a role floor.
 *
 * 403 rather than 404 here: these routes are all under /api/admin, so their existence is not
 * a secret — only the right to use them is.
 */
export function requireRole(min: Role): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user')
    if (!user) throw new HttpError(401, 'Sign in to continue')
    if (user.status === 'blocked') throw new HttpError(403, 'This account has been blocked')
    if (!atLeast(user.role, min))
      throw new HttpError(403, 'You do not have permission to access this')
    return next()
  }
}
