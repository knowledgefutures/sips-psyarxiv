/**
 * A preprint's version DOIs as they stand (`GET /api/dois/:id`), polled while one is being
 * registered and the tab is visible: every 3 s, backing off after two minutes. When one settles,
 * the cached record is refetched so the rest of the page (citation, exports) follows.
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
      if (!query.state.data?.versions.some((v) => v.state === 'pending')) return false
      since.current ??= Date.now()
      return pollDelay(Date.now() - since.current)
    },
  })

  const pending = useRef<Set<number> | null>(null)
  useEffect(() => {
    if (!q.data) return
    const now = new Set(q.data.versions.filter((v) => v.state === 'pending').map((v) => v.version))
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

/** The status by version number. */
export function byVersion(data: DoiStatusResponse | undefined): Map<number, VersionDoiState> {
  return new Map((data?.versions ?? []).map((v) => [v.version, v]))
}
