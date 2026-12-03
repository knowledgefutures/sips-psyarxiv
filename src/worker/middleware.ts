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
import { msSince } from '~/shared/sql-time'

import { getSessionUser, hasSessionCookie } from './auth'
import { type Constraint, db, session as d1SessionFor } from './db'
import type { AppContext, AppEnv, SessionUser, UserRow } from './env'
import { HttpError, now } from './http'

/**
 * Resolve the cookie to a `users` row, creating it on first sign-in.
 *
 * This is where identity becomes authorization. KF Auth says who you are; the row says what
 * you may do. `BOOTSTRAP_ADMIN_EMAILS` exists only so the very first deploy has someone who
 * can promote everyone else — it is checked on every sign-in so a locked-out admin can be
 * recovered by editing a var, but it can only ever *raise* a role, never lower one.
 */
function isBootstrapAdmin(c: AppContext, email: string): boolean {
  return (c.env.BOOTSTRAP_ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email)
}

/**
 * KF console accounts whose members are admins here (`BOOTSTRAP_ADMIN_ACCOUNTS`, e.g. `kf` on
 * staging, so KF staff can run it). Read from the sign-in's orgs claim, so it is applied at
 * sign-in only, and like the email list it only ever raises a role.
 */
export function inBootstrapAccounts(
  env: AppContext['env'],
  info: Record<string, unknown>,
): boolean {
  const wanted = (env.BOOTSTRAP_ADMIN_ACCOUNTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (!wanted.length) return false
  const orgs = info['https://knowledgefutures.org/orgs']
  if (!Array.isArray(orgs)) return false
  return orgs.some(
    (o) =>
      !!o &&
      typeof (o as { slug?: unknown }).slug === 'string' &&
      wanted.includes((o as { slug: string }).slug.toLowerCase()),
  )
}

/** Raise a signed-in person to admin, once, when their KF account is on the bootstrap list. */
export async function promoteByAccount(
  c: AppContext,
  session: SessionUser,
  info: Record<string, unknown>,
): Promise<void> {
  if (!inBootstrapAccounts(c.env, info)) return
  const { row } = await findOrCreateUser(c, session)
  if (atLeast(row.role, 'admin')) return
  await db(c)
    .update(schema.users)
    .set({ role: 'admin' as Role, updatedAt: now() })
    .where(eq(schema.users.id, row.id))
  console.log('[auth] admin by KF account', { user: row.id })
}

/** What someone whose KF account carries an unverified address is told (`findOrCreateUser`). */
export const UNVERIFIED_EMAIL =
  'This email address is not verified on your KF account. Verify it there, then sign in again.'

/**
 * The `users` row for a signed-in identity, created on first sign-in. Shared by `loadUser` and
 * the sign-in callback (auth.ts), which claims OSF records for the row before the first page.
 *
 * Resolve by KF Auth's `sub` (the row's id, or the `kf_sub` that took it over), then by a
 * verified email. An identity with no row and no verified email gets none (403).
 *
 * The email fallback is not a convenience. `users.email` is unique, so a person whose
 * row was created under one `sub` and who later arrives under another — a KF account
 * remade, an ORCID sign-in where there was an emailed code, a row seeded by hand before
 * they ever signed in — used to hit the unique index, have the insert quietly do
 * nothing, and end up **signed in with no user row**: authenticated, and treated as
 * anonymous, with nothing in the logs to say so. Adopting the existing row also keeps
 * their submissions attached, which re-keying it would not.
 */
export async function findOrCreateUser(
  c: AppContext,
  session: SessionUser,
): Promise<{ row: UserRow; created: boolean }> {
  const d = db(c)
  const email = session.email.trim().toLowerCase()
  const [byId] = await d.select().from(schema.users).where(eq(schema.users.id, session.sub))
  if (byId) return { row: byId, created: false }
  const [bySub] = await d.select().from(schema.users).where(eq(schema.users.kfSub, session.sub))
  if (bySub) return { row: bySub, created: false }
  // Past here a row is made, or handed over, by email, so KF Auth must have verified that this
  // person holds the address (an ORCID sign-in can carry one nobody verified). Without this,
  // someone carrying another person's address would sign in as them where a row exists, and
  // where none does yet would hold the row that its owner, or an admin adding the address as a
  // moderator, lands on later. Refused before the lookup, so the answer says nothing about
  // whether the address has an account.
  if (!session.emailVerified) {
    if (session.emailVerified === undefined) {
      console.warn('[auth] no email_verified claim; refusing a row by email', {
        sub: session.sub,
      })
    }
    throw new HttpError(403, UNVERIFIED_EMAIL)
  }
  const [byEmail] = await d.select().from(schema.users).where(eq(schema.users.email, email))
  if (byEmail) {
    // The row remembers the `sub`, so this person's later requests find it above.
    await d
      .update(schema.users)
      .set({ kfSub: session.sub, updatedAt: now() })
      .where(eq(schema.users.id, byEmail.id))
    return { row: { ...byEmail, kfSub: session.sub }, created: false }
  }

  await d
    .insert(schema.users)
    .values({
      id: session.sub,
      email: session.email,
      name: session.name,
      givenName: session.givenName ?? null,
      familyName: session.familyName ?? null,
      role: (isBootstrapAdmin(c, email) ? 'admin' : 'author') as Role,
      lastSeenAt: now(),
    })
    .onConflictDoNothing()
  const [created] = await d.select().from(schema.users).where(eq(schema.users.id, session.sub))
  if (!created) {
    // Nothing by id, nothing by email, and the insert still did not land. Something is
    // wrong with the row rather than with this request; say so instead of serving the
    // page as though nobody is signed in.
    console.error('[auth] could not create or find a user row', { sub: session.sub, email })
    throw new HttpError(500, 'Your account could not be loaded. Try again in a moment.')
  }
  return { row: created, created: true }
}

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
  const { row: existing, created } = await findOrCreateUser(c, session)
  if (created) {
    c.set('user', existing)
    return next()
  }
  const shouldBeAdmin = !!session.emailVerified && isBootstrapAdmin(c, email)

  // A new email from KF Auth may already sit on another row (an admin added the new address,
  // as a moderator or beta tester, before the person changed their KF email). Make room first:
  // copying the email over would hit the unique index and fail every request this person makes.
  // An unverified new address is not taken over from another row, nor copied onto this one.
  let syncEmail = session.emailVerified ? session.email : existing.email
  let claimed = false
  if (session.emailVerified && existing.email.toLowerCase() !== email) {
    const claim = await claimEmail(c.env.DB, existing, session.email)
    claimed = true
    syncEmail = claim.email
    existing.role = claim.role
    existing.betaTester = claim.betaTester
  }

  // Keep name/email in step with KF Auth, and honor the bootstrap list upward only.
  // Write only when something changed or an hour has passed: this runs on every signed-in API
  // call, and a D1 write per page view is the most expensive thing a request can do.
  const promote = shouldBeAdmin && !atLeast(existing.role, 'admin')
  const seenRecently = existing.lastSeenAt != null && msSince(existing.lastSeenAt) < 3_600_000
  // Name parts too, but only from a cookie that carries them: one from before they were
  // read has neither key and leaves the row's parts alone.
  const parts =
    session.givenName !== undefined || session.familyName !== undefined
      ? { givenName: session.givenName ?? null, familyName: session.familyName ?? null }
      : { givenName: existing.givenName, familyName: existing.familyName }
  const partsChanged =
    parts.givenName !== existing.givenName || parts.familyName !== existing.familyName
  if (
    promote ||
    !seenRecently ||
    existing.email !== syncEmail ||
    existing.name !== session.name ||
    partsChanged
  ) {
    await d
      .update(schema.users)
      .set({
        email: syncEmail,
        name: session.name,
        ...parts,
        lastSeenAt: now(),
        // The role and beta access only where this request changed them: writing back what was
        // read a moment ago would undo an admin's change made in between.
        ...(promote ? { role: 'admin' as Role } : claimed ? { role: existing.role } : {}),
        ...(claimed ? { betaTester: existing.betaTester } : {}),
      })
      .where(eq(schema.users.id, existing.id))
  }

  const user = { ...existing, email: syncEmail, name: session.name, ...parts }
  c.set('user', promote ? { ...user, role: 'admin' as Role } : user)
  return next()
}

/**
 * Every request reads D1 through one session (Sessions API), so its reads after the first can be
 * answered by the replica nearest the reader rather than the primary, which is in Western
 * Europe.
 *
 * - A signed-in request, any write and anything under `/auth` start at the primary
 *   (`first-primary`). The `users` row that decides what someone may do is read there, as
 *   before, and every later read in the request is at least as new as the primary was then:
 *   no one sees an older state than when every query went to the primary. Only where the later
 *   reads are answered changes.
 * - An anonymous read (a file download, a DOI's status) may start anywhere
 *   (`first-unconstrained`), a moment behind the primary, as the public API's reads already are.
 *
 * Within a session D1 keeps the order, so a read after a write sees it; writes always go to the
 * primary. The cron uses the binding as it is.
 */
export const d1Session: MiddlewareHandler<AppEnv> = async (c, next) => {
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  // A DOI's status is the same for everyone and resolves no session (index.ts), so a cookie
  // says nothing there: without this, a made-up one sent every such read to the primary.
  const signedIn = hasSessionCookie(c) && !c.req.path.startsWith('/api/dois/')
  const constraint: Constraint =
    read && !signedIn && !c.req.path.startsWith('/auth/')
      ? 'first-unconstrained'
      : 'first-primary'
  c.env = { ...c.env, DB: d1SessionFor(c.env.DB, constraint) }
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

/** Every column that holds a `users.id`, for moving a placeholder's links to the real row. */
const USER_REFERENCES: [table: string, column: string][] = [
  ['people', 'user_id'],
  ['preprints', 'submitter_id'],
  ['submissions', 'submitter_id'],
  ['submissions', 'declared_by'],
  ['submission_authors', 'user_id'],
  ['declaration_sets', 'created_by'],
  ['submission_flags', 'created_by'],
  ['events', 'actor_id'],
  ['feedback', 'user_id'],
  ['feedback_comments', 'user_id'],
  ['beta_updates', 'created_by'],
]

/**
 * Make room for an email a user's row is about to take from KF Auth.
 *
 * Another row may already hold it. One that has never signed in is an admin's placeholder for
 * the same person (added as a moderator or beta tester by the new address): it is folded in,
 * with the higher of the two roles, beta access if either had it, and anything already linked
 * to it moved across, then removed. One that has signed in belongs to a different KF account:
 * the row keeps its old email and the clash is logged for an admin, rather than the unique
 * index failing every request this person makes.
 *
 * Returns the email, role and beta access the row should have.
 */
export async function claimEmail(
  DB: D1Database,
  user: { id: string; email: string; role: Role; betaTester: boolean },
  email: string,
): Promise<{ email: string; role: Role; betaTester: boolean }> {
  const other = await DB.prepare(
    `SELECT id, role, beta_tester AS betaTester, last_seen_at AS lastSeenAt FROM users
     WHERE lower(email) = lower(?) AND id != ?`,
  )
    .bind(email, user.id)
    .first<{ id: string; role: Role; betaTester: number; lastSeenAt: string | null }>()
  if (!other) return { email, role: user.role, betaTester: user.betaTester }
  if (other.lastSeenAt != null) {
    console.warn('[auth] email already belongs to another account; keeping the old one', {
      user: user.id,
      other: other.id,
      email,
    })
    return { email: user.email, role: user.role, betaTester: user.betaTester }
  }
  await DB.batch([
    ...USER_REFERENCES.map(([table, column]) =>
      DB.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(user.id, other.id),
    ),
    DB.prepare(`UPDATE events SET entity_id = ? WHERE entity_type = 'user' AND entity_id = ?`).bind(
      user.id,
      other.id,
    ),
    DB.prepare('DELETE FROM users WHERE id = ?').bind(other.id),
  ])
  return {
    email,
    role: atLeast(other.role, user.role) ? other.role : user.role,
    betaTester: user.betaTester || !!other.betaTester,
  }
}
