/**
 * Timestamps as D1 stores them: SQLite's `datetime('now')` form, `2026-12-03 05:27:07`, in UTC
 * with no zone. `new Date()` would read that form as local time, so every reading goes through
 * `parseSqlTime`.
 */

/** Now, or `date`, in SQLite's form. */
export function sqlNow(date = new Date()): string {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

/** A stored timestamp as a Date: SQLite's form as UTC; an ISO string as written. */
export function parseSqlTime(s: string): Date {
  return new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`)
}

/** Milliseconds from a stored timestamp to now. */
export function msSince(s: string, now = Date.now()): number {
  return now - parseSqlTime(s).getTime()
}

/** Days, fractional, from a stored timestamp to now. */
export function daysSince(s: string, now = Date.now()): number {
  return msSince(s, now) / 86_400_000
}
