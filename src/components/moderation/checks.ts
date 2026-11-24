/** The moderators' checks, as admins keep them (Staff, Moderation checks). */
import { useQuery } from '@tanstack/react-query'

import { apiGet } from '~/lib/api-client'
import type { ModerationCheck } from '~/shared/checks'

/** All checks, retired ones too: old decisions show what they recorded. */
export function useChecks(): ModerationCheck[] {
  const { data } = useQuery({
    queryKey: ['checks'],
    queryFn: () => apiGet<{ checks: ModerationCheck[] }>('/api/moderation/checks'),
    staleTime: 300_000,
  })
  return data?.checks ?? []
}

/** The checks a new review asks for. */
export function useActiveChecks(): ModerationCheck[] {
  return useChecks().filter((c) => c.active)
}
