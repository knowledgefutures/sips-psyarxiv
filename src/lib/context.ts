import { useQuery } from '@tanstack/react-query'

import type { Role } from '~/shared/roles'

export interface AppContext {
  user: {
    id: string
    email: string
    name: string
    role: Role
    status: string
    orcid: string | null
    /** The ORCID came from the person's ORCID login on KF; the profile can't change it. */
    orcidVerified?: boolean
    /** The OSF account linked on KF, whose OSF-era preprints are this account's. */
    osfGuid?: string | null
    affiliation: string | null
    languages: string[]
    createdAt: string
    /** KF profile picture; null for initials. */
    image: string | null
  } | null
  capabilities: {
    isModerator: boolean
    isAdmin: boolean
    isBetaTester?: boolean
    /** Sees the Feedback button: a tester, or anyone signed in on staging. */
    canFeedback?: boolean
  }
  /** Set while an admin views the site as `user`, read only. */
  viewingAs?: { adminName: string } | null
  accountUrl?: string
  /** Turnstile on the submit button, when the site has it set up. */
  turnstileSiteKey?: string | null
  /** Gauge's page script for readers' pages (src/lib/gauge.ts); null when off. */
  gaugeScript?: string | null
  /** True on localhost with DEV_LOGIN=1: the sign-in page offers a no-OIDC sign-in. */
  devLogin: boolean
  /** Writes are off for maintenance: submitting, moderating and editing wait. */
  readOnly?: boolean
  /** The staging copy of the site: emails logged, test DOIs, a sample of the catalog. */
  staging?: boolean
}

const CACHE_KEY = 'psyarxiv:context'

/**
 * The last context this browser saw. The header renders from it at once — avatar, Moderation,
 * Admin — instead of waiting a round trip to find out who is signed in, and the real answer
 * replaces it a moment later. It only decides what the page shows first: every endpoint checks
 * the session and role itself, so a stale copy can't grant anything.
 */
function cachedContext(): AppContext | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as AppContext) : undefined
  } catch {
    return undefined
  }
}

function remember(ctx: AppContext) {
  try {
    if (ctx.user) localStorage.setItem(CACHE_KEY, JSON.stringify(ctx))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    // Storage unavailable: the header just waits for the server, as before.
  }
}

/** Forget the cached sign-in (on sign-out), so the next page doesn't show the old avatar. */
export function forgetContext() {
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    // Nothing cached to forget.
  }
}

/** Who is signed in. One request per page load, shared by every component that asks. */
export function useAppContext() {
  return useQuery<AppContext>({
    queryKey: ['context'],
    queryFn: async () => {
      const res = await fetch('/api/context', { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load context')
      const ctx = (await res.json()) as AppContext
      remember(ctx)
      return ctx
    },
    // Show the cached copy immediately but treat it as stale, so it's confirmed right away.
    initialData: cachedContext,
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
  })
}

/** Sign in through KF (OIDC), coming back to the current page. */
export function loginUrl(returnTo = window.location.pathname + window.location.search) {
  return `/auth/login?returnTo=${encodeURIComponent(returnTo)}`
}

/**
 * A path on this site to come back to, from a `?return=` parameter, or null if it is missing or
 * could lead elsewhere (`//host`, `/\host`, a full URL).
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null
  // A browser drops tabs and newlines and reads a backslash as a slash: `/\t/host` is `//host`.
  // oxlint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null
  return value
}

/**
 * Connect a login (OSF, ORCID) on KF and come back to `returnTo`: the one way any page links to
 * it. The Worker's `/auth/connect/:provider` sends the person to KF's Logins page and back
 * through a silent sign-in, which reads the new identity (a verified ORCID, the OSF account).
 */
export function connectUrl(
  provider: 'orcid' | 'osf',
  returnTo = window.location.pathname + window.location.search,
) {
  return `/auth/connect/${provider}?returnTo=${encodeURIComponent(returnTo)}`
}
