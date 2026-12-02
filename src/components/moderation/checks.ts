/** The moderators' checks, as admins keep them (Staff, Moderation checks). */
import { useQuery } from '@tanstack/react-query'

import { apiGet } from '~/lib/api-client'
import type { ChecklistValue, ModerationCheck } from '~/shared/checks'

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

/** Why an accept needs a second click: checks left unmarked or marked as a problem. */
export function checksWarning(
  checks: ModerationCheck[],
  checklist: Record<string, ChecklistValue>,
): string | null {
  const failed = checks.filter((c) => checklist[c.key] === 'fail')
  const open = checks.filter((c) => !checklist[c.key])
  const parts = [
    failed.length
      ? `marked as a problem: ${failed.map((c) => c.label.toLowerCase()).join('; ')}`
      : '',
    open.length ? `${open.length} of ${checks.length} not marked` : '',
  ].filter(Boolean)
  return parts.length ? `Checks ${parts.join(', and ')}.` : null
}
