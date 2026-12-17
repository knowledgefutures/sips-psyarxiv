/**
 * Sign-in through KF Auth (OpenID Connect), discovery-first. Needs an OAuth client in the KF
 * Console with this site's `/auth/callback` among its redirect URIs. Without one, local
 * development signs in through `devLogin` below, which refuses to run unless `DEV_LOGIN=1` and
 * APP_URL is a localhost URL.
 *
 * PKCE S256, 24+ byte CSRF state, httpOnly/secure/sameSite cookies, access tokens used once for
 * userinfo then discarded, relative-path-only return URLs.
 *
 * The session cookie carries identity only. Roles come from the `users` row, resolved per
 * request in middleware; see the note in env.ts.
 */
import type { MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie'

import { base64Url, randomToken, sha256 } from './crypto'
import type { AppContext, AppEnv, SessionUser } from './env'
import { HttpError } from './http'
import { findOrCreateUser, promoteByAccount } from './middleware'
import { claimOsfRecords, readIdentities, recordIdentities } from './osf-claim'
import { spreadOrcid } from './published-orcid'
import { adoptPeople, claimAuthorRows } from './submissions/coauthors'

const SESSION_COOKIE = 'px_session'
const OAUTH_COOKIE = 'px_oauth'
const CLAIM_COOKIE = 'px_claim'
/**
 * How long a session lasts without use. Using the site while signed in renews it (`keepSession`),
 * so someone is signed out only after this long away.
 */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30
/** A session is renewed once it is this old: a day's use sets one cookie, not one per request. */
const SESSION_RENEW_AFTER_MS = 86_400_000

/**
 * Bump when the session payload's shape changes. Old cookies are then treated as absent, so
 * the user re-authenticates instead of the app reading fields that aren't there.
 */
const SESSION_VERSION = 2

/**
 * Cookies signed before sessions carried their own expiry (`exp`) are accepted until this
 * moment, a week after that release: they were set for a week, so by then every browser has
 * dropped its copy or been given a renewed one. After it a cookie without an expiry is refused,
 * so a copied one stops working rather than lasting until the secret changes.
 */
const NO_EXPIRY_UNTIL = Date.UTC(2026, 11, 11)

/** The signed session payload: identity, the payload's version, and when it stops counting. */
export function sessionPayload(user: SessionUser, nowMs = Date.now()): string {
  return JSON.stringify({ v: SESSION_VERSION, exp: nowMs + SESSION_TTL_SECONDS * 1000, ...user })
}

/** A verified payload's identity and expiry; null when it is another version or has expired. */
function parseSession(
  raw: string,
  nowMs: number,
): { user: SessionUser; exp: number | null } | null {
  try {
    const { v, exp, ...user } = JSON.parse(raw) as SessionUser & { v?: number; exp?: unknown }
    if (v !== SESSION_VERSION) return null
    if (typeof exp === 'number' ? exp < nowMs : nowMs > NO_EXPIRY_UNTIL) return null
    return { user, exp: typeof exp === 'number' ? exp : null }
  } catch {
    return null
  }
}

/** The identity in a verified session payload; null when it is another version or has expired. */
export function readSessionPayload(raw: string, nowMs = Date.now()): SessionUser | null {
  return parseSession(raw, nowMs)?.user ?? null
}

/**
 * The same session with a full life ahead of it, when it is due one: a day or more since it
 * was last set, or set before sessions lasted this long. Null when it is fresh or not valid.
 */
export function renewedSessionPayload(raw: string, nowMs = Date.now()): string | null {
  const session = parseSession(raw, nowMs)
  if (!session) return null
  const fullLife = SESSION_TTL_SECONDS * 1000
  if (session.exp !== null && session.exp - nowMs > fullLife - SESSION_RENEW_AFTER_MS) return null
  return sessionPayload(session.user, nowMs)
}

interface OidcConfig {
  authorization_endpoint: string
  token_endpoint: string
  userinfo_endpoint: string
}

let discovered: OidcConfig | null = null

/** Discovery-first: never hardcode endpoint paths. Cached per isolate. */
export async function discover(issuerUrl: string): Promise<OidcConfig> {
  if (discovered) return discovered
  const res = await fetch(`${issuerUrl.replace(/\/$/, '')}/.well-known/openid-configuration`)
  if (!res.ok) {
    throw new Error(`KF Auth discovery failed at ${issuerUrl} (${res.status})`)
  }
  discovered = (await res.json()) as OidcConfig
  return discovered
}

async function pkceChallenge(verifier: string): Promise<string> {
  return base64Url(await sha256(verifier))
}

/** Only relative paths — blocks open redirects. */
/**
 * A path on this site to return to after sign-in; anything else goes home. Resolved as a URL
 * rather than checked by prefix: browsers read `/\evil.example` (and the same with a tab or
 * newline inside) as `//evil.example`.
 */
export function safeReturnTo(raw: string | undefined): string {
  // oxlint-disable-next-line no-control-regex
  if (!raw || !raw.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(raw)) return '/'
  const base = 'https://return.invalid'
  try {
    const u = new URL(raw, base)
    if (u.origin !== base) return '/'
    // Resolving drops dot segments, so `/.//evil.example` comes out as `//evil.example`.
    const path = u.pathname + u.search + u.hash
    return path.startsWith('//') ? '/' : path
  } catch {
    return '/'
  }
}

function isSecure(c: AppContext): boolean {
  return new URL(c.env.APP_URL).protocol === 'https:'
}

/**
 * Fail legibly when the cookie secret is missing.
 *
 * Without this, an unset `SESSION_SECRET` reaches `crypto.subtle.importKey` as `undefined`
 * and surfaces as `Cannot initialize N7workerd3api12SubtleCrypto10JsonWebKeyE...` on every
 * request — an error that says nothing about the actual cause.
 */
function sessionSecret(c: AppContext): string {
  const secret = c.env.SESSION_SECRET
  if (!secret) {
    throw new Error(
      'SESSION_SECRET is not set. Locally: cp .dev.vars.example .dev.vars and fill it in ' +
        '(openssl rand -hex 32). Deployed: wrangler secret put SESSION_SECRET.',
    )
  }
  return secret
}

export async function startLogin(c: AppContext): Promise<Response> {
  const cfg = await discover(c.env.OIDC_ISSUER_URL)
  const verifier = randomToken(32)
  const state = randomToken(24)
  const returnTo = safeReturnTo(c.req.query('returnTo'))
  // When we already know the address — the submission flow just collected it — pass it on.
  // KF Auth reads `login_hint` as "this person has given us an email and not a password",
  // and opens on the emailed-code form with it filled in.
  const loginHint = c.req.query('login_hint')?.trim().toLowerCase()
  // `prompt=none`: sign in again without a screen, as the return from connecting OSF on KF
  // does, so the callback reads the new identity.
  const silent = c.req.query('prompt') === 'none'

  await setSignedCookie(
    c,
    OAUTH_COOKIE,
    JSON.stringify({ verifier, state, returnTo, silent, exp: Date.now() + 600_000 }),
    sessionSecret(c),
    { httpOnly: true, secure: isSecure(c), sameSite: 'Lax', path: '/', maxAge: 600 },
  )

  const url = new URL(cfg.authorization_endpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', c.env.OIDC_CLIENT_ID)
  url.searchParams.set('redirect_uri', `${c.env.APP_URL}/auth/callback`)
  url.searchParams.set('scope', 'openid profile email')
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', await pkceChallenge(verifier))
  url.searchParams.set('code_challenge_method', 'S256')
  if (loginHint && loginHint.includes('@')) url.searchParams.set('login_hint', loginHint)
  if (silent) url.searchParams.set('prompt', 'none')

  return c.redirect(url.toString(), 302)
}

/** A name claim as stored: trimmed, at most 200 characters, null when empty or absent. */
export function namePart(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : null
}

/**
 * Failures a fresh start fixes: the state cookie gone (it lasts ten minutes, and verifying an
 * address on KF Auth can take longer) or replaced by a second sign-in, or the code already spent.
 * KF Auth's pages can send the browser to the callback twice with one code; the first request is
 * cut off, but its exchange can use the code up, and the second is refused. KF Auth is signed in
 * by then, so starting again gets a fresh code without a screen.
 */
const RETRYABLE = new Set(['oauth_state_missing', 'oauth_state_mismatch', 'oauth_token_exchange'])
/** Counts automatic restarts, so a failure that keeps happening reaches the reader. */
const RETRY_COOKIE = 'px_login_retry'
const MAX_RETRIES = 2

/**
 * Start the sign-in again where that can help (above), at most twice in two minutes; otherwise
 * back to the home page with a reason, and the reason in the logs. The page explains
 * `email_unverified` (SiteLayout); the others are ours to read, not the reader's. Only a
 * failure that reaches the reader is logged as an error.
 */
function failLogin(c: AppContext, reason: string, detail?: string, returnTo?: string): Response {
  const why = `${reason}${detail ? ` — ${detail.slice(0, 300)}` : ''}`
  const tries = Number(getCookie(c, RETRY_COOKIE)) || 0
  if (RETRYABLE.has(reason) && tries < MAX_RETRIES) {
    console.warn(`[auth] sign-in retried (${tries + 1} of ${MAX_RETRIES}): ${why}`)
    setCookie(c, RETRY_COOKIE, String(tries + 1), {
      httpOnly: true,
      secure: isSecure(c),
      sameSite: 'Lax',
      path: '/auth',
      maxAge: 120,
    })
    return c.redirect(`/auth/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`, 302)
  }
  console.error(`[auth] sign-in failed: ${why}`)
  deleteCookie(c, RETRY_COOKIE, { path: '/auth', secure: isSecure(c) })
  return c.redirect(`/?error=${reason}`, 302)
}

export async function completeLogin(c: AppContext): Promise<Response> {
  const raw = await getSignedCookie(c, sessionSecret(c), OAUTH_COOKIE)
  if (!raw) return failLogin(c, 'oauth_state_missing')

  const { verifier, state, returnTo, silent, exp } = JSON.parse(raw) as {
    verifier: string
    state: string
    returnTo: string
    silent?: boolean
    exp?: number
  }
  // One use, within ten minutes: a saved copy of this cookie can't be played back at KF Auth.
  deleteCookie(c, OAUTH_COOKIE, { path: '/', secure: isSecure(c) })
  if (typeof exp === 'number' && exp < Date.now()) {
    return failLogin(c, 'oauth_state_missing', 'expired', returnTo)
  }
  if (c.req.query('state') !== state) {
    return failLogin(c, 'oauth_state_mismatch', undefined, returnTo)
  }

  const code = c.req.query('code')
  // A silent sign-in KF couldn't complete (signed out there): ask with a screen instead.
  if (
    !code &&
    silent &&
    /^(login|consent|interaction)_required$/.test(c.req.query('error') ?? '')
  ) {
    return c.redirect(`/auth/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`, 302)
  }
  if (!code) return failLogin(c, 'oauth_no_code', c.req.query('error') ?? undefined)

  const cfg = await discover(c.env.OIDC_ISSUER_URL)
  const tokenRes = await fetch(cfg.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${c.env.APP_URL}/auth/callback`,
      client_id: c.env.OIDC_CLIENT_ID,
      client_secret: c.env.OIDC_CLIENT_SECRET,
      code_verifier: verifier,
    }),
  })
  if (!tokenRes.ok) {
    const detail = `${tokenRes.status} ${await tokenRes.text()}`
    return failLogin(c, 'oauth_token_exchange', detail, returnTo)
  }

  const { access_token } = (await tokenRes.json()) as { access_token: string }
  const infoRes = await fetch(cfg.userinfo_endpoint, {
    headers: { Authorization: `Bearer ${access_token}` },
  })
  if (!infoRes.ok) return failLogin(c, 'oauth_userinfo', String(infoRes.status))

  const info = (await infoRes.json()) as Record<string, unknown>

  const email = String(info['email'] ?? '')
  // An account created by an emailed code carries `name: ""` until its owner fills one in,
  // and `??` does not catch an empty string — without this the site shows a nameless
  // author on the queue and in the byline.
  const name = String(info['name'] ?? '').trim() || email || 'User'

  /*
   * Identity only, and deliberately small. This used to carry the userinfo's orgs claim as
   * well, which nothing here reads (roles come from the `users` row). Someone on twenty-odd
   * KF console accounts pushed the URL-encoded cookie past the 4,096 bytes a browser will
   * store, and a browser drops an oversized cookie without a word: sign-in completed, the
   * redirect landed, and the next request arrived signed out. The avatar is kept only as a short http(s) URL for the same reason — a
   * `data:` URL would overflow it on its own.
   */
  const picture = info['picture'] ?? info['image']
  const image =
    typeof picture === 'string' && /^https?:\/\//.test(picture) && picture.length <= 500
      ? picture
      : null
  const user: SessionUser = {
    sub: String(info['sub']),
    email,
    name,
    image,
    emailVerified: info['email_verified'] === true,
    // The stored parts only: KF Auth sends nothing rather than guess from `name` (kf-console
    // 097958d), so a missing part stays null here too.
    givenName: namePart(info['given_name']),
    familyName: namePart(info['family_name']),
  }
  const payload = sessionPayload(user)
  if (encodeURIComponent(payload).length > 3000) {
    console.warn(`[auth] session cookie is ${encodeURIComponent(payload).length} bytes encoded`)
  }

  if (!(await accountFor(c, user))) return failLogin(c, 'email_unverified')

  await claimAtSignIn(c, user, info)
  await adoptAtSignIn(c, user)
  await spreadAtSignIn(c, user)
  await promoteByAccount(c, user, info).catch((e) => console.error('[auth] promote failed', e))

  // Access token is used once for userinfo, then discarded — never stored.
  await setSession(c, payload)
  deleteCookie(c, RETRY_COOKIE, { path: '/auth', secure: isSecure(c) })

  return c.redirect(safeReturnTo(returnTo), 302)
}

/**
 * The account row, made or found at sign-in rather than on the first page. False for someone
 * whose address KF Auth has not verified and who has no row yet: they get none (middleware.ts),
 * so they are sent back signed out and told why, instead of signed in to a site that refuses
 * every request. Any other failure is left for the first request to meet again.
 */
async function accountFor(c: AppContext, user: SessionUser): Promise<boolean> {
  try {
    await findOrCreateUser(c, user)
  } catch (e) {
    if (e instanceof HttpError && e.status === 403) return false
    console.error('[auth] account row not ready at sign-in', e)
  }
  return true
}

/**
 * OSF-era records come with the person (osf-claim.ts): the identities claim names the OSF
 * account and verified ORCID linked on KF, which are stored on the account and claim the
 * imported people and preprints that match. A failure here never stops the sign-in; the next
 * one tries again, and the claim is safe to repeat.
 */
async function claimAtSignIn(
  c: AppContext,
  session: SessionUser,
  info: Record<string, unknown>,
): Promise<void> {
  const identities = readIdentities(info)
  if (!identities.osf && !identities.orcid) return
  try {
    const { row } = await findOrCreateUser(c, session)
    const usable = await recordIdentities(c.env.DB, row, identities)
    const result = await claimOsfRecords(c.env.DB, row.id, usable)
    if (result.people.length || result.preprints || result.conflicts.length) {
      console.log('[auth] OSF claim', { user: row.id, ...result })
    }
  } catch (e) {
    console.error('[auth] OSF claim failed', e)
  }
}

/**
 * Preprints listing this person's verified email become theirs (coauthors.ts): their author
 * entries, and the `people` rows publishing made for them before, merged into one. After the OSF
 * claim, so an ORCID iD it just verified is the account's and an OSF row it just claimed is the
 * one kept. Never stops the sign-in.
 */
async function adoptAtSignIn(c: AppContext, session: SessionUser): Promise<void> {
  if (!session.emailVerified) return
  try {
    const { row } = await findOrCreateUser(c, session)
    // The address KF Auth just verified, which the row takes on its next request.
    const user = { ...row, email: session.email }
    const rows = await claimAuthorRows(c.env.DB, user, true)
    const people = await adoptPeople(c.env.DB, user)
    if (rows || people) console.log('[auth] adopted by email', { user: row.id, rows, people })
  } catch (e) {
    console.error('[auth] adopting by email failed', e)
  }
}

/**
 * The account's verified ORCID iD onto its entries on published versions and its author pages
 * (published-orcid.ts). After the claims, which may have just verified the iD or given the
 * account the entries. Never stops the sign-in.
 */
async function spreadAtSignIn(c: AppContext, session: SessionUser): Promise<void> {
  try {
    const { row } = await findOrCreateUser(c, session)
    const spread = await spreadOrcid(c.env, row.id)
    if (spread) {
      console.log('[auth] ORCID spread', {
        user: row.id,
        entries: spread.entries.length,
        preprints: spread.preprints.length,
        people: spread.people.length,
      })
    }
  } catch (e) {
    console.error('[auth] spreading the ORCID failed', e)
  }
}

/**
 * The submission a signed-out author has just started, remembered across the sign-in trip.
 *
 * The post exists server-side before the author has an account — it is created `unverified`
 * and nobody can see it. This cookie is what lets the site reattach it once they come back
 * signed in: it is the proof that *this browser* wrote that post, which the email address
 * alone cannot give us (they might sign in with a different one).
 *
 * Short-lived and signed. The worst it can do is attach a post nobody else can see to the
 * person sitting at the keyboard who wrote it.
 */
export async function setPendingClaim(c: AppContext, postId: string): Promise<void> {
  await setSignedCookie(c, CLAIM_COOKIE, postId, sessionSecret(c), {
    httpOnly: true,
    secure: isSecure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60,
  })
}

export async function readPendingClaim(c: AppContext): Promise<string | null> {
  if (!getCookie(c, CLAIM_COOKIE)) return null
  const raw = await getSignedCookie(c, sessionSecret(c), CLAIM_COOKIE)
  return raw || null
}

export function clearPendingClaim(c: AppContext): void {
  c.header(
    'Set-Cookie',
    `${CLAIM_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(c) ? '; Secure' : ''}`,
    { append: true },
  )
}

async function setSession(c: AppContext, payload: string): Promise<void> {
  await setSignedCookie(c, SESSION_COOKIE, payload, sessionSecret(c), {
    httpOnly: true,
    secure: isSecure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
}

/**
 * Using the site keeps a person signed in: after a request that found their account, a session
 * a day old or more is set again with a full life. It runs where `loadUser` does, so never on
 * the public API, whose answers are shared and cached. A blocked account's session is left to
 * run out, and so is one whose request failed.
 */
export const keepSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  const user = c.get('user')
  if (!user || user.status === 'blocked' || c.res.status >= 400) return
  const raw = await getSignedCookie(c, sessionSecret(c), SESSION_COOKIE)
  const renewed = raw ? renewedSessionPayload(raw) : null
  if (renewed) await setSession(c, renewed)
}

export async function getSessionUser(c: AppContext): Promise<SessionUser | null> {
  // Most traffic here is anonymous — readers browsing published posts. Check for the cookie
  // before deriving a key, so the common path does no crypto and a missing secret cannot
  // break requests that were never going to be signed in.
  if (!getCookie(c, SESSION_COOKIE)) return null

  const raw = await getSignedCookie(c, sessionSecret(c), SESSION_COOKIE)
  return raw ? readSessionPayload(raw) : null
}

/**
 * Whether the request carries a session cookie at all, signed or not: enough to start its D1
 * session at the primary (`d1Session`), without checking the signature twice.
 */
export function hasSessionCookie(c: AppContext): boolean {
  return getCookie(c, SESSION_COOKIE) !== undefined
}

export function clearSession(c: AppContext): void {
  for (const name of [SESSION_COOKIE, OAUTH_COOKIE, CLAIM_COOKIE]) {
    c.header(
      'Set-Cookie',
      `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(c) ? '; Secure' : ''}`,
      { append: true },
    )
  }
}

/**
 * Local-only sign-in: `GET /auth/dev-login?email=…&name=…&returnTo=…`.
 *
 * Writes the same signed session cookie OIDC would, so everything downstream (the users row,
 * roles, the bootstrap admin list) behaves exactly as it will in production. Refused unless
 * `DEV_LOGIN=1` *and* APP_URL is localhost — production sets neither.
 */
export async function devLogin(c: AppContext): Promise<Response> {
  const host = new URL(c.env.APP_URL).hostname
  if (c.env.DEV_LOGIN !== '1' || !(host === 'localhost' || host === '127.0.0.1')) {
    return c.text('Not found', 404)
  }
  const email = (c.req.query('email') ?? '').trim().toLowerCase()
  if (!email.includes('@')) return c.text('?email= is required', 400)
  const name = c.req.query('name')?.trim() || email.split('@')[0]!
  // `verified=0` tries an unverified address (the email-verification check).
  const emailVerified = c.req.query('verified') !== '0'
  // `given=` and `family=` stand in for KF Auth's stored name parts.
  const user: SessionUser = {
    sub: `dev:${email}`,
    email,
    name,
    emailVerified,
    givenName: namePart(c.req.query('given')),
    familyName: namePart(c.req.query('family')),
  }
  if (!(await accountFor(c, user))) return failLogin(c, 'email_unverified')
  await setSession(c, sessionPayload(user))
  return c.redirect(safeReturnTo(c.req.query('returnTo')), 302)
}
