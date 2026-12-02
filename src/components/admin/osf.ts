/** Shapes and helpers for GET /api/admin/osf (src/worker/routes/admin.ts). */
import { useQuery } from '@tanstack/react-query'

import { apiGet } from '~/lib/api-client'

/** One period of moderation statistics: a month (`month` set) or a week (`period` is its Monday). */
export interface OsfMonth {
  month: string
  period?: string
  submitted: number
  accepted: number
  rejected: number
  withdrawn: number
  medianHoursToDecision: number | null
  activeModerators: number
  withdrawalRequests: { approved: number; declined: number; pending: number }
}

export interface OsfSummary {
  importedAt: string
  versions: number
  works: number
  catalog: number
  publishedWorks: number
  withdrawnWorks: number
  publicVersions: number
  historySubmissions: { rejected: number; pending: number }
  people: number
  peopleWithOrcid: number
  peopleWithVerifiedOrcid: number
  peopleWithAffiliation: number
  reviewActions: number
  withdrawalRequests: number
  withdrawalRequestActions: number
  linkedProjects: { scraped: number; public: number; private: number; deleted: number }
  fileHistories: { scraped: number; of: number }
  messageTemplatesFromHistory: number
  recurringMessagesByKind: Record<string, number>
  moderators: number
}

export interface OsfModerator {
  id: string
  name: string
  group: string
  registered: string | null
  orcid: string | null
  /** Role of an account here with the same name, if any. */
  accountRole: string | null
}

export interface OsfImport {
  /** The rolling sync from OSF (src/worker/osf-sync.ts). */
  sync?: {
    enabled: boolean
    /** OSF changes up to this time are in. */
    since: string
    lastRunAt: string | null
    caughtUpAt: string | null
    pausedUntil: number | null
    lastError: string | null
    totals: { works: number; newWorks: number; newVersions: number; withdrawn: number }
    recent: string[]
    /** Works a run passed over because they could not be read or written. */
    failed: { id: string; error: string; at: string }[]
  }
  /** Copies of OSF manuscripts in R2 (src/worker/mirror.ts). Counts are null on an empty queue. */
  copies?: {
    total: number | null
    done: number | null
    pending: number | null
    failed: number | null
    gone: number | null
    bytes: number | null
    currentTotal: number | null
    currentDone: number | null
    enabled: boolean
    manualPause: boolean
    pausedUntil: number | null
    lastRunAt: string | null
    runs: {
      startedAt: string
      copied: number
      bytes: number
      retried: number
      gone: number
      throttled: number
      note: string | null
    }[]
    errors: { status: string; error: string; n: number }[]
  }
  importedAt: string | null
  summary: OsfSummary | null
  monthly: OsfMonth[]
  /** Weekly rows, from imports since 2026-10-19; `month` is absent, `period` is the Monday. */
  weekly?: (Omit<OsfMonth, 'month'> & { month?: string; period: string })[]
  moderators: OsfModerator[]
  provider: Record<string, unknown> | null
  versions: { imported: number; withFileHistory: number }
}

export function useOsfImport() {
  return useQuery({
    queryKey: ['admin-osf'],
    queryFn: () => apiGet<OsfImport>('/api/admin/osf'),
    staleTime: 5 * 60_000,
  })
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

export function formatHours(h: number | null): string {
  if (h == null) return '–'
  return h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} d`
}

/** The last `n` months' median time to decision (the median of the monthly medians). */
export function recentMedianHours(monthly: OsfMonth[], n = 12): number | null {
  return median(
    monthly
      .slice(-n)
      .map((m) => m.medianHoursToDecision)
      .filter((h): h is number => h != null),
  )
}
