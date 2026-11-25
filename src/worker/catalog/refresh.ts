/** The cron's half of aggregates.ts: what each stored aggregate is computed from. */
import { readReplica } from '../db'
import type { WorkerEnv } from '../env'
import { now } from '../http'
import { usageStats } from '../usage'
import { CHANGED, isDue, refreshAggregates, store } from './aggregates'
import { keywordCounts } from './keywords'
import {
  catalogFacets,
  STORED_SUBJECT_MIN,
  SUBJECT_FACETS_PREFIX,
  subjectCounts,
  subjectFacets,
} from './search'
import { computeStats } from './stats'

/**
 * The counts are read from a replica (`readReplica`), so the seconds they take don't hold the
 * primary, where writes go; what is due, and the results, are read and written there. A
 * replica is at most a few seconds behind, well inside how stale a stored count may be.
 */
export async function refreshCatalogAggregates(env: WorkerEnv): Promise<void> {
  const replica = readReplica(env)
  try {
    const done = await refreshAggregates(env.DB, {
      stats: () => computeStats(replica.DB),
      facets: () => catalogFacets(replica),
      subject_counts: () => subjectCounts(replica.DB),
      keywords: () => keywordCounts(replica.DB),
      usage: () => usageStats(replica.DB),
    })
    if (done.length) console.log(`[aggregates] recomputed ${done.join(', ')}`)
    // One heavy computation a minute at most: subject facets wait for a run with nothing else.
    else await refreshSubjectFacets(env, replica)
  } catch (err) {
    console.error('[aggregates] refresh failed', err)
  }
}

/**
 * The stored facets of the large subjects (`STORED_SUBJECT_MIN`, from the stored subject
 * counts), one subject a run: each takes up to 2.5 s of D1, and all eight in one run overloaded
 * production's D1 on 2026-11-25, then failed and ran again each minute. A subject is due as the
 * other aggregates are (`isDue`); one that is no longer large loses its row.
 */
export async function refreshSubjectFacets(env: WorkerEnv, replica: WorkerEnv): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT key, value, computed_at AS at FROM catalog_aggregates
     WHERE key IN (?, 'subject_counts') OR key LIKE ? || '%'`,
  )
    .bind(CHANGED, SUBJECT_FACETS_PREFIX)
    .all<{ key: string; value: string; at: string }>()
  const at = new Map(results.map((r) => [r.key, r.at]))
  const counts = results.find((r) => r.key === 'subject_counts')
  if (!counts) return
  const large = (JSON.parse(counts.value) as { id: string; n: number }[])
    .filter((s) => s.n >= STORED_SUBJECT_MIN)
    .map((s) => s.id)

  const gone = results
    .filter((r) => r.key.startsWith(SUBJECT_FACETS_PREFIX))
    .map((r) => r.key)
    .filter((k) => !large.includes(k.slice(SUBJECT_FACETS_PREFIX.length)))
  for (const k of gone) {
    await env.DB.prepare('DELETE FROM catalog_aggregates WHERE key = ?').bind(k).run()
  }

  // Never computed first, then the oldest.
  const nowMs = Date.now()
  const key = (id: string) => `${SUBJECT_FACETS_PREFIX}${id}`
  const due = large
    .filter((id) => isDue(at.get(key(id)), at.get(CHANGED), nowMs))
    .sort((a, b) => (at.get(key(a)) ?? '').localeCompare(at.get(key(b)) ?? ''))
  const next = due[0]
  if (!next) return
  const started = now()
  await store(env.DB, key(next), await subjectFacets(replica, next), started)
  console.log(`[aggregates] recomputed subject facets ${next}`)
}
