/**
 * Version and base DOIs as the public sees them, for the Worker's status endpoint
 * (`GET /api/dois/:id`) and the pages that poll it. A DOI is real only when Doily registered it in
 * `live` mode; a `test` or `simulated` one is shown as a test DOI that does not resolve, and never
 * reaches `preprint_versions.doi` (or `preprints.base_doi`), the API, the exports or the citation
 * tags.
 */
import type { DoiMode, DoiStatus } from '~/db/schema'

export interface VersionDoiState {
  version: number
  state: DoiStatus
  /** Only once registered. */
  doi: string | null
  /** Registered in `test` or `simulated` mode: shown, but not a link to doi.org. */
  test: boolean
}

export interface DoiStatusResponse {
  versions: VersionDoiState[]
  /** The preprint's base DOI (version 0), resolving to the latest version; null when it has none. */
  base: VersionDoiState | null
}

export function isRealDoi(row: { status: DoiStatus; mode: DoiMode | null }): boolean {
  return row.status === 'registered' && row.mode === 'live'
}

export function publicDoiState(row: {
  version: number
  status: DoiStatus
  mode: DoiMode | null
  doi: string | null
}): VersionDoiState {
  const registered = row.status === 'registered' && !!row.doi
  return {
    version: row.version,
    state: row.status,
    doi: registered ? row.doi : null,
    test: registered && row.mode !== 'live',
  }
}

/** What a page shows for a version's DOI. */
export type ShownDoi =
  | { kind: 'real'; doi: string }
  | { kind: 'test'; doi: string }
  | { kind: 'pending' }
  | null

/**
 * The record's DOI (real, edge-cached) and `doiPending` first; the live status, once it has
 * come, overrides. A refused DOI shows nothing to the public.
 */
export function shownDoi(
  v: { doi: string | null; doiPending?: boolean },
  live: VersionDoiState | undefined,
): ShownDoi {
  if (v.doi) return { kind: 'real', doi: v.doi }
  if (live?.state === 'registered' && live.doi) {
    return { kind: live.test ? 'test' : 'real', doi: live.doi }
  }
  if (live ? live.state === 'pending' : v.doiPending) return { kind: 'pending' }
  return null
}

/** Poll every 3 s for two minutes, then every 10 s, then every 30 s after ten minutes. */
export function pollDelay(elapsedMs: number): number {
  if (elapsedMs < 2 * 60_000) return 3_000
  if (elapsedMs < 10 * 60_000) return 10_000
  return 30_000
}
