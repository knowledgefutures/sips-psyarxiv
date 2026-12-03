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
  /**
   * False where this site has no registrar set up (production until PsyArXiv's prefix comes
   * over): a pending DOI then stays pending, so pages don't poll for it.
   */
  canRegister?: boolean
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

/** What the DOI spot in a version page's side box shows. */
export type SideBoxDoi =
  | { kind: 'doi'; shown: NonNullable<ShownDoi> }
  /** Not the latest: a link to it; `own` when this version's DOI shows in the version history. */
  | { kind: 'latest'; own: boolean }
  | null

const doiRank = (s: ShownDoi) =>
  s?.kind === 'real' ? 3 : s?.kind === 'test' ? 2 : s?.kind === 'pending' ? 1 : 0

/**
 * The latest version's page shows one DOI: the base, or the version's own when it has a better
 * one (a preprint with no base, or a base still on its way while the version's resolves), so the
 * page never loses its DOI. Any other page (an older version, an earlier file) points to the
 * latest instead; its own DOI is in the version history.
 */
export function sideBoxDoi(latest: boolean, base: ShownDoi, own: ShownDoi): SideBoxDoi {
  if (!latest) return { kind: 'latest', own: !!own }
  const best = doiRank(own) > doiRank(base) ? own : base
  return best ? { kind: 'doi', shown: best } : null
}

/**
 * The DOI a citation names (`citation_doi`, the Cite box, RIS and BibTeX): on the latest
 * version, the base once it is real, since it resolves to whatever is latest; otherwise, and on
 * any older version, the version's own. Both are real (live) DOIs or null.
 */
export function citationDoi(
  latest: boolean,
  baseDoi: string | null | undefined,
  versionDoi: string | null,
): string | null {
  return (latest && baseDoi) || versionDoi
}

/**
 * Poll every 3 s for two minutes, then every 10 s, then every 30 s after ten minutes, and stop
 * after half an hour: a registration takes well under a minute, and every reader of the page
 * polls, so a DOI that never comes must not be asked after for as long as tabs stay open.
 */
export function pollDelay(elapsedMs: number): number | false {
  if (elapsedMs < 2 * 60_000) return 3_000
  if (elapsedMs < 10 * 60_000) return 10_000
  if (elapsedMs < 30 * 60_000) return 30_000
  return false
}
