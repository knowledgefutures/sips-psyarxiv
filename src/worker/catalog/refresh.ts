/** The cron's half of aggregates.ts: what each stored aggregate is computed from. */
import type { WorkerEnv } from '../env'
import { usageStats } from '../usage'
import { refreshAggregates } from './aggregates'
import { keywordCounts } from './keywords'
import { catalogFacets, subjectCounts } from './search'
import { computeStats } from './stats'

export async function refreshCatalogAggregates(env: WorkerEnv): Promise<void> {
  try {
    const done = await refreshAggregates(env.DB, {
      stats: () => computeStats(env.DB),
      facets: () => catalogFacets(env),
      subject_counts: () => subjectCounts(env.DB),
      keywords: () => keywordCounts(env.DB),
      usage: () => usageStats(env.DB),
    })
    if (done.length) console.log(`[aggregates] recomputed ${done.join(', ')}`)
  } catch (err) {
    console.error('[aggregates] refresh failed', err)
  }
}
