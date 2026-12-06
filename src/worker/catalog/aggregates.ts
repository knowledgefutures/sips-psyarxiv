import { parseSqlTime } from '~/shared/sql-time'

/**
 * Counts over the whole catalog, computed once and stored in `catalog_aggregates`.
 *
 * `/stats`, the unfiltered facets, the subject counts and the keyword list each read every
 * published preprint: 0.6–1.7 s of D1 apiece, measured 2026-10-29. The edge cache is per data
 * center, so behind it each busy colo recomputed them about once a minute, and D1 runs one
 * query at a time: thirty or forty colos would have spent all of its time on the home page.
 * Now the cron recomputes them (`refresh.ts`) and a reader's miss costs one primary-key read.
 *
 * A stored value is recomputed when the catalog has changed since it was computed (moderation,
 * submissions, taxonomy edits and the OSF importer mark it), but at most once an hour, so a
 * moderator accepting ten preprints in ten minutes costs one recount, not ten; and otherwise
 * once a day; one value a cron run. Each recompute of all four reads a few million D1 rows;
 * every 15 minutes, as at first, came to ~350M rows a day (2026-11-17). `usage` (views and downloads) moves with the
 * ten-minute rollup rather than the catalog, so it is kept apart and recomputed hourly.
 */
import { now } from '../http'

export const AGGREGATE_KEYS = ['stats', 'facets', 'subject_counts', 'keywords', 'usage'] as const
export type AggregateKey = (typeof AGGREGATE_KEYS)[number]

/** The row whose `computed_at` is the last catalog change. */
export const CHANGED = 'changed'
const HOUR_MS = 60 * 60_000
const MAX_AGE_MS: Record<AggregateKey, number> = {
  stats: 24 * HOUR_MS,
  facets: 24 * HOUR_MS,
  subject_counts: 24 * HOUR_MS,
  keywords: 24 * HOUR_MS,
  usage: HOUR_MS,
}
/** A change waits until the stored value is at least this old. */
const MIN_AGE_MS = HOUR_MS

export async function store(
  db: D1Database,
  key: string,
  value: unknown,
  at: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO catalog_aggregates (key, value, computed_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, computed_at = excluded.computed_at`,
    )
    .bind(key, JSON.stringify(value), at)
    .run()
}

/**
 * The stored value under `key`. Before the cron has stored one (a new database), it is
 * computed here and stored.
 */
export async function aggregate<T>(
  db: D1Database,
  key: AggregateKey,
  compute: () => Promise<T>,
): Promise<T> {
  const row = await db
    .prepare('SELECT value FROM catalog_aggregates WHERE key = ?')
    .bind(key)
    .first<{ value: string }>()
  if (row) return JSON.parse(row.value) as T
  const at = now()
  const value = await compute()
  await store(db, key, value, at)
  return value
}

/**
 * The stored value under `key`, or null before the cron has stored one: for a value too costly
 * to compute while a reader waits, whose caller has a cheaper way without it.
 */
export async function storedAggregate<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db
    .prepare('SELECT value FROM catalog_aggregates WHERE key = ?')
    .bind(key)
    .first<{ value: string }>()
  return row ? (JSON.parse(row.value) as T) : null
}

/** Something public changed (a preprint published, versioned or withdrawn). */
export async function markCatalogChanged(db: D1Database): Promise<void> {
  await store(db, CHANGED, null, now())
}

/** `YYYY-MM-DD HH:MM:SS` UTC to milliseconds. */
const ms = (at: string) => parseSqlTime(at).getTime()

/**
 * Whether a value computed `at` is due: never computed, computed before the last change (and at
 * least `MIN_AGE_MS` ago), or older than `maxAgeMs`.
 */
export function isDue(
  at: string | undefined,
  changed: string | undefined,
  nowMs: number,
  maxAgeMs = 24 * HOUR_MS,
): boolean {
  if (!at) return true
  const age = nowMs - ms(at)
  // `>=`: a change in the same second as the computation may not be in it.
  return (changed != null && changed >= at && age >= MIN_AGE_MS) || age > maxAgeMs
}

/** Which keys are due: never computed, computed before the last change, or too old. */
export function dueKeys(
  computedAt: Map<string, string>,
  nowMs: number,
  keys: readonly AggregateKey[] = AGGREGATE_KEYS,
): AggregateKey[] {
  const changed = computedAt.get(CHANGED)
  return keys.filter((k) => isDue(computedAt.get(k), changed, nowMs, MAX_AGE_MS[k]))
}

/**
 * Recompute the first value that is due, one a run, so the others wait for the next minutes.
 * A change makes all four catalog counts due at once, and computing them back to back in one
 * run (a few million rows within seconds) overloaded production's D1 on 2026-12-03 22:53 and
 * 2026-12-06 14:45 and 15:49, failing readers' requests. The time stored is when the
 * computation started, so a change made during it is caught next run.
 */
export async function refreshAggregates(
  db: D1Database,
  compute: Record<AggregateKey, () => Promise<unknown>>,
): Promise<AggregateKey[]> {
  const { results } = await db
    .prepare('SELECT key, computed_at AS at FROM catalog_aggregates')
    .all<{ key: string; at: string }>()
  const [key] = dueKeys(new Map(results.map((r) => [r.key, r.at])), Date.now())
  if (!key) return []
  const at = now()
  await store(db, key, await compute[key](), at)
  return [key]
}
