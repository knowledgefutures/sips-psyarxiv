/**
 * A preprint's version DOIs and base DOI as they stand (`GET /api/dois/:id`), polled while one
 * is being registered and the tab is visible: every 3 s, backing off after two minutes. When one
 * settles, the cached record is refetched so the rest of the page (citation, exports) follows.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { apiGet } from '~/lib/api-client'
import { pollDelay, type DoiStatusResponse, type VersionDoiState } from '~/shared/dois'

export function useDoiStatus(preprintId: string | null | undefined, enabled = true) {
  const qc = useQueryClient()
  // When the current wait began, for the back-off.
  const since = useRef<number | null>(null)
  const q = useQuery({
    queryKey: ['doi-status', preprintId],
    queryFn: () => apiGet<DoiStatusResponse>(`/api/dois/${encodeURIComponent(preprintId!)}`),
    enabled: !!preprintId && enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const data = query.state.data
      if (!pendingOf(data).size || data?.canRegister === false) return false
      since.current ??= Date.now()
      return pollDelay(Date.now() - since.current)
    },
  })

  const pending = useRef<Set<number> | null>(null)
  useEffect(() => {
    if (!q.data) return
    const now = pendingOf(q.data)
    const before = pending.current
    pending.current = now
    if (!before) return
    // A new wait (registered again) polls quickly from the start.
    if (!now.size) since.current = null
    if ([...before].some((v) => !now.has(v)) && preprintId) {
      void qc.invalidateQueries({ queryKey: ['preprint', preprintId] })
    }
  }, [q.data, preprintId, qc])

  return q
}

/** The versions, and the base (version 0), whose DOI is on its way. */
function pendingOf(data: DoiStatusResponse | undefined): Set<number> {
  const all = [...(data?.versions ?? []), ...(data?.base ? [data.base] : [])]
  return new Set(all.filter((v) => v.state === 'pending').map((v) => v.version))
}

/** The status by version number. */
export function byVersion(data: DoiStatusResponse | undefined): Map<number, VersionDoiState> {
  return new Map((data?.versions ?? []).map((v) => [v.version, v]))
}
