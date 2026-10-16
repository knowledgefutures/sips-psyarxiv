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
    affiliation: string | null
    languages: string[]
    createdAt: string
    /** KF profile picture; null for initials. */
    image: string | null
  } | null
  capabilities: { isModerator: boolean; isAdmin: boolean }
  accountUrl?: string
  /** True on localhost with DEV_LOGIN=1: the sign-in page offers a no-OIDC sign-in. */
  devLogin: boolean
}

/** Who is signed in. One request per page load, shared by every component that asks. */
export function useAppContext() {
  return useQuery<AppContext>({
    queryKey: ['context'],
    queryFn: async () => {
      const res = await fetch('/api/context', { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load context')
      return res.json()
    },
    staleTime: 60_000,
  })
}

/** Sign in through KF (OIDC), coming back to the current page. */
export function loginUrl(returnTo = window.location.pathname + window.location.search) {
  return `/auth/login?returnTo=${encodeURIComponent(returnTo)}`
}
