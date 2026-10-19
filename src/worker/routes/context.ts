/** `GET /api/context` — who is signed in and what they may do. The SPA's first request. */
import { Hono } from 'hono'

import { isAdmin, isModerator } from '~/shared/roles'

import type { AppEnv } from '../env'

export const context = new Hono<AppEnv>().get('/', (c) => {
  const user = c.get('user')
  // The avatar isn't stored: it comes from KF on each sign-in, in the session cookie.
  const image = c.get('session')?.image ?? null
  const devLogin =
    c.env.DEV_LOGIN === '1' && ['localhost', '127.0.0.1'].includes(new URL(c.env.APP_URL).hostname)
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
    },
    accountUrl: c.env.OIDC_ACCOUNT_URL,
    devLogin,
  })
})
