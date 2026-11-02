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

// An update's `date` is a UTC timestamp; the page groups and labels it by the viewer's own day.

function toDate(when: string): Date {
  // A bare `YYYY-MM-DD` is a day in the viewer's time zone (midday, so no zone moves it).
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(when) ? `${when}T12:00:00` : when)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** The viewer's local day of a timestamp, `YYYY-MM-DD`. */
export function localDay(when: string | Date = new Date()): string {
  const d = typeof when === 'string' ? toDate(when) : when
  if (Number.isNaN(d.getTime())) return String(when)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A local day as a timestamp: now if it is today, else midday that day. */
export function dayToTimestamp(day: string): string {
  return day === localDay() ? new Date().toISOString() : toDate(day).toISOString()
}

/** A timestamp as "Oct 21, 2026", in the viewer's time zone. */
export function formatDay(when: string): string {
  const d = toDate(when)
  if (Number.isNaN(d.getTime())) return when
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}
