/** `GET /api/context` — who is signed in and what they may do. The SPA's first request. */
import { Hono } from 'hono'

import { isAdmin, isModerator } from '~/shared/roles'

import { listChecks } from '../checks'
import type { AppEnv, WorkerEnv } from '../env'
import { isReadOnly, isStaging } from '../hosting'

/** The logins this app may ask KF to connect: they arrive in the identities claim. */
export const CONNECTABLE = ['osf', 'orcid'] as const
export type Connectable = (typeof CONNECTABLE)[number]

/**
 * KF's Logins page, asked to connect a login (OSF, ORCID) for this app and come back through a
 * silent sign-in that reads the new identity and claims (planning: osf-login-plan.md §Connect
 * OSF). `returnTo` is a path here, already checked with `safeReturnTo`. Only `/auth/connect/:provider`
 * (index.ts) calls this: pages link there through `connectUrl` (src/lib/context.ts), so every
 * login is connected the same way.
 */
export function connectLoginUrl(
  env: Pick<WorkerEnv, 'OIDC_ISSUER_URL' | 'OIDC_CLIENT_ID' | 'APP_URL'>,
  provider: Connectable,
  returnTo: string,
): string {
  const back = `${env.APP_URL}/auth/login?prompt=none&returnTo=${encodeURIComponent(returnTo)}`
  const url = new URL('/logins', new URL(env.OIDC_ISSUER_URL).origin)
  url.searchParams.set('link', provider)
  url.searchParams.set('app', env.OIDC_CLIENT_ID)
  url.searchParams.set('return_to', back)
  return url.toString()
}

/** Gauge's page script from GAUGE_SCRIPT_URL; null when that is empty or the site runs locally. */
export function gaugeScript(env: { APP_URL: string; GAUGE_SCRIPT_URL?: string }): string | null {
  const local = ['localhost', '127.0.0.1'].includes(new URL(env.APP_URL).hostname)
  return (!local && env.GAUGE_SCRIPT_URL) || null
}

export const context = new Hono<AppEnv>()
  /** What moderators check, for /about/workflow: the active checks' labels. */
  .get('/checks', async (c) => {
    const checks = await listChecks(c.env.DB)
    return c.json({ checks: checks.filter((x) => x.active).map((x) => x.label) })
  })
  .get('/', (c) => {
    const user = c.get('user')
    // The avatar isn't stored: it comes from KF on each sign-in, in the session cookie.
    const image = c.get('session')?.image ?? null
    const devLogin =
      c.env.DEV_LOGIN === '1' &&
      ['localhost', '127.0.0.1'].includes(new URL(c.env.APP_URL).hostname)
    c.header('Cache-Control', 'private, no-store')
    return c.json({
      user: user
        ? {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            status: user.status,
            orcid: user.orcid,
            orcidVerified: user.orcidVerified,
            osfGuid: user.osfGuid,
            affiliation: user.affiliation,
            languages: user.languages,
            createdAt: user.createdAt,
            image,
          }
        : null,
      capabilities: {
        isModerator: isModerator(user?.role),
        isAdmin: isAdmin(user?.role),
        isBetaTester: !!user?.betaTester,
        /** Staging files notes in production's list, which decides; anyone signed in sees the button. */
        canFeedback: !!user && (!!user.betaTester || !!c.env.FEEDBACK_RELAY_URL),
      },
      accountUrl: c.env.OIDC_ACCOUNT_URL,
      /** An admin viewing as `user`, read only (#150): the page shows a banner to stop. */
      viewingAs: c.get('viewer') && user ? { adminName: c.get('viewer')!.name } : null,
      /** Turnstile on the submit button (#152), when it is set up. */
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null,
      gaugeScript: gaugeScript(c.env),
      devLogin,
      /** Writes are off for maintenance (READ_ONLY=1): the page says so. */
      readOnly: isReadOnly(c.env),
      /** The staging copy: a banner across the top says so. */
      staging: isStaging(c.env),
    })
  })
