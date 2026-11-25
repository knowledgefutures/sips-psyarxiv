/**
 * KF Auth (OIDC) — discovery-first, per `kf-auth-v1/conventions/auth.md`.
 *
 * Copied from vanderbilt/ameriquests (itself from jocn/forum). Needs an OAuth client `sips_psyarxiv`
 * in the KF console (KF staff → OAuth clients) with redirect URIs
 * `https://next.psyarxiv.org/auth/callback` (and www at cutover) and `http://localhost:4770/auth/callback`.
 *
 * Until those credentials exist, local dev signs in through `devLogin` below, which refuses
 * to run unless `DEV_LOGIN=1` and APP_URL is a localhost URL.
 *
 * Security checklist from those conventions: PKCE S256, 24+ byte CSRF state,
 * httpOnly/secure/sameSite cookies, access tokens used once for userinfo then discarded,
 * relative-path-only return URLs.
 *
 * One deliberate difference from `hot`: the session cookie carries identity only. Roles come
 * from the `users` row, resolved per request in middleware — see the note in env.ts.
 */
import { getCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'

import type { AppContext, SessionUser } from './env'
import { findOrCreateUser, promoteByAccount } from './middleware'
import { claimOsfRecords, readIdentities, recordIdentities } from './osf-claim'

const SESSION_COOKIE = 'px_session'
const OAUTH_COOKIE = 'px_oauth'
const CLAIM_COOKIE = 'px_claim'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7

/**
 * Bump when the session payload's shape changes. Old cookies are then treated as absent, so
 * the user re-authenticates instead of the app reading fields that aren't there.
 */
const SESSION_VERSION = 2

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

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function randomToken(byteLength = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)))
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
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
    return u.origin === base ? u.pathname + u.search + u.hash : '/'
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
  // does (planning: osf-login-plan.md §Connect OSF), so the callback reads the new identity.
  const silent = c.req.query('prompt') === 'none'

  await setSignedCookie(
    c,
    OAUTH_COOKIE,
    JSON.stringify({ verifier, state, returnTo, silent }),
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

/** Back to the home page with a reason, and the reason in the logs: these never reach a person. */
function failLogin(c: AppContext, reason: string, detail?: string): Response {
  console.error(`[auth] sign-in failed: ${reason}${detail ? ` — ${detail.slice(0, 300)}` : ''}`)
  return c.redirect(`/?error=${reason}`, 302)
}

export async function completeLogin(c: AppContext): Promise<Response> {
  const raw = await getSignedCookie(c, sessionSecret(c), OAUTH_COOKIE)
  if (!raw) return failLogin(c, 'oauth_state_missing')

  const { verifier, state, returnTo, silent } = JSON.parse(raw) as {
    verifier: string
    state: string
    returnTo: string
    silent?: boolean
  }
  if (c.req.query('state') !== state) return failLogin(c, 'oauth_state_mismatch')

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
    return failLogin(c, 'oauth_token_exchange', `${tokenRes.status} ${await tokenRes.text()}`)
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
   * redirect landed, and the next request arrived signed out (found on jocn/forum,
   * 2026-10-08). The avatar is kept only as a short http(s) URL for the same reason — a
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
  const payload = JSON.stringify({ v: SESSION_VERSION, ...user })
  if (encodeURIComponent(payload).length > 3000) {
    console.warn(`[auth] session cookie is ${encodeURIComponent(payload).length} bytes encoded`)
  }

  await claimAtSignIn(c, user, info)
  await promoteByAccount(c, user, info).catch((e) => console.error('[auth] promote failed', e))

  // Access token is used once for userinfo, then discarded — never stored.
  await setSignedCookie(c, SESSION_COOKIE, payload, sessionSecret(c), {
    httpOnly: true,
    secure: isSecure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })

  return c.redirect(safeReturnTo(returnTo), 302)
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

export async function getSessionUser(c: AppContext): Promise<SessionUser | null> {
  // Most traffic here is anonymous — readers browsing published posts. Check for the cookie
  // before deriving a key, so the common path does no crypto and a missing secret cannot
  // break requests that were never going to be signed in.
  if (!getCookie(c, SESSION_COOKIE)) return null

  const raw = await getSignedCookie(c, sessionSecret(c), SESSION_COOKIE)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as SessionUser & { v?: number }
    if (parsed.v !== SESSION_VERSION) return null
    return parsed
  } catch {
    return null
  }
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
  // `verified=0` tries an unverified address (the #157 check).
  const emailVerified = c.req.query('verified') !== '0'
  // `given=` and `family=` stand in for KF Auth's stored name parts (#178).
  const user: SessionUser = {
    sub: `dev:${email}`,
    email,
    name,
    emailVerified,
    givenName: namePart(c.req.query('given')),
    familyName: namePart(c.req.query('family')),
  }
  await setSignedCookie(
    c,
    SESSION_COOKIE,
    JSON.stringify({ v: SESSION_VERSION, ...user }),
    sessionSecret(c),
    { httpOnly: true, secure: false, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_SECONDS },
  )
  return c.redirect(safeReturnTo(c.req.query('returnTo')), 302)
}
