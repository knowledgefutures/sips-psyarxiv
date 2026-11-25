/** The cron's half of aggregates.ts: what each stored aggregate is computed from. */
import { readReplica } from '../db'
import type { WorkerEnv } from '../env'
import { usageStats } from '../usage'
import { refreshAggregates } from './aggregates'
import { keywordCounts } from './keywords'
import { catalogFacets, subjectCounts } from './search'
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
      // Off: eight subjects in one run overloaded production's D1 on 2026-11-25 (its replicas
      // didn't answer, so every scan ran on the primary) and, failing, it ran again each minute.
      // Stored empty, a subject page computes its facets as before. To come back one subject a run.
      subject_facets: async () => ({}),
      subject_counts: () => subjectCounts(replica.DB),
      keywords: () => keywordCounts(replica.DB),
      usage: () => usageStats(replica.DB),
    })
    if (done.length) console.log(`[aggregates] recomputed ${done.join(', ')}`)
  } catch (err) {
    console.error('[aggregates] refresh failed', err)
  }
}
