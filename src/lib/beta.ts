/**
 * Beta testing updates for testers: the list, and whether it has anything this browser hasn't
 * shown yet (the dot on the feedback control).
 */
import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import type { BetaUpdate } from '~/shared/beta'

import { apiGet } from './api-client'
import { useAppContext } from './context'

const SEEN_KEY = 'psyarxiv:beta-updates-seen'

export function useBetaUpdates() {
  const { data: ctx } = useAppContext()
  const allowed = !!ctx?.capabilities.isBetaTester || !!ctx?.capabilities.isAdmin
  return useQuery({
    queryKey: ['beta-updates'],
    queryFn: () => apiGet<{ updates: BetaUpdate[] }>('/api/me/beta-updates'),
    enabled: allowed,
    staleTime: 10 * 60_000,
  })
}

// The ids last shown on the page, kept in localStorage and shared with every hook in the tab.
const listeners = new Set<() => void>()
let seenCache: string | null = null

function readSeen(): string {
  if (seenCache == null) {
    try {
      seenCache = localStorage.getItem(SEEN_KEY) ?? ''
    } catch {
      seenCache = ''
    }
  }
  return seenCache
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Some update hasn't been shown on the updates page in this browser. */
export function useUnseenBetaUpdates(): boolean {
  const { data } = useBetaUpdates()
  const seen = new Set(useSyncExternalStore(subscribe, readSeen, () => '').split(','))
  return !!data?.updates.some((u) => !seen.has(u.id))
}

export function markBetaUpdatesSeen(updates: BetaUpdate[]) {
  const ids = updates.map((u) => u.id).join(',')
  if (ids === readSeen()) return
  seenCache = ids
  try {
    localStorage.setItem(SEEN_KEY, ids)
  } catch {
    // Not remembered; the dot shows again on the next visit.
  }
  for (const fn of listeners) fn()
}

/** `2026-10-21` as "21 Oct 2026", in UTC so the day doesn't shift. */
export function formatDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return day
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
