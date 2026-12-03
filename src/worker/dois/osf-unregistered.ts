/**
 * OSF DOIs that were never registered: an imported version shows the DOI OSF gave it, but OSF's
 * deposit failed or never ran (the 2026-11-19 audit found 151; every version OSF accepted after
 * COS lost the 10.31234 prefix on 2026-12-02 is one too). Nothing else sends an imported version's
 * DOI, so an admin finds them here and queues them: a `version_dois` row like an accepted
 * version's, which the sweep sends under the same name (`versionDoi` gives OSF's
 * `<prefix>/osf.io/<id>_v<n>`), 25 every ten minutes.
 *
 * A version qualifies only if its DOI is exactly that name under `DOI_PREFIX`, it is published,
 * it has a record of its own (`HAS_OWN_RECORD`) and no DOI row yet. doi.org is asked about each;
 * only one doi.org says it does not know is queued. Doily checks again in live mode and refuses a
 * name Crossref already has, so a DOI registered in between is never overwritten.
 */
import { HAS_OWN_RECORD } from '../catalog/own-record'

/** Versions checked per request; doi.org is asked about each. */
export const CHECK_LIMIT = 300

/** doi.org lookups at once. */
const CONCURRENCY = 6

export interface OsfDoiCandidate {
  versionId: string
  preprintId: string
  version: number
  doi: string
  title: string | null
  postedAt: string | null
}

/** The SQL a candidate passes, the version as `pv`. `?` is the DOI prefix. */
const QUALIFIES = `
  p.source = 'osf' AND p.state = 'published' AND p.purged_at IS NULL AND pv.state = 'published'
  AND lower(pv.doi) = lower(? || '/osf.io/' || pv.preprint_id || '_v' || pv.version)
  AND NOT EXISTS (SELECT 1 FROM version_dois d WHERE d.version_id = pv.id)
  AND ${HAS_OWN_RECORD()}`

/**
 * Pasted DOIs, doi.org links or version ids (`abcde_v2`), as DOIs under `prefix`, lowercased.
 * Anything else is returned as not understood.
 */
export function parseOsfDois(text: string, prefix: string): { dois: string[]; bad: string[] } {
  const dois = new Set<string>()
  const bad: string[] = []
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw
      .trim()
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
      .replace(/^doi:/i, '')
      .toLowerCase()
    if (!t) continue
    if (/^10\.\d{4,9}\/osf\.io\/[a-z0-9]+_v\d+$/.test(t)) dois.add(t)
    else if (/^[a-z0-9]+_v\d+$/.test(t)) dois.add(`${prefix}/osf.io/${t}`)
    else bad.push(raw.trim())
  }
  return { dois: [...dois], bad }
}

/**
 * The versions that qualify: posted on or after `since` (a date, `YYYY-MM-DD`), or named in
 * `dois`. At most `CHECK_LIMIT`, oldest first; `more` says whether others were left out.
 */
export async function osfDoiCandidates(
  db: D1Database,
  prefix: string,
  o: { since?: string | null; dois?: string[] },
): Promise<{ candidates: OsfDoiCandidate[]; more: boolean }> {
  const since = o.since ?? null
  const dois = o.dois ?? []
  if (!since && !dois.length) return { candidates: [], more: false }
  const { results } = await db
    .prepare(
      `SELECT pv.id AS versionId, pv.preprint_id AS preprintId, pv.version, pv.doi,
         coalesce(pv.title, p.title) AS title, pv.posted_at AS postedAt
       FROM preprint_versions pv JOIN preprints p ON p.id = pv.preprint_id
       WHERE ${QUALIFIES}
         AND ((? IS NOT NULL AND pv.posted_at >= ?)
              OR lower(pv.doi) IN (SELECT value FROM json_each(?)))
       ORDER BY pv.posted_at, pv.id LIMIT ?`,
    )
    .bind(prefix, since, since, JSON.stringify(dois), CHECK_LIMIT + 1)
    .all<OsfDoiCandidate>()
  return { candidates: results.slice(0, CHECK_LIMIT), more: results.length > CHECK_LIMIT }
}

export type Registration = 'registered' | 'unregistered' | 'unknown'

/** Whether doi.org knows the DOI: its handle API answers responseCode 1 if so, 100 if not. */
export async function doiRegistration(
  doi: string,
  fetcher: typeof fetch = fetch,
): Promise<Registration> {
  const path = doi.split('/').map(encodeURIComponent).join('/')
  try {
    const res = await fetcher(`https://doi.org/api/handles/${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status !== 200 && res.status !== 404) {
      await res.body?.cancel()
      return 'unknown'
    }
    const body = (await res.json()) as { responseCode?: number }
    if (body.responseCode === 1) return 'registered'
    if (body.responseCode === 100) return 'unregistered'
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

/** Each candidate with doi.org's answer, a few at a time. */
export async function checkRegistrations<T extends { doi: string }>(
  items: T[],
  fetcher: typeof fetch = fetch,
): Promise<(T & { registration: Registration })[]> {
  const out: (T & { registration: Registration })[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      const item = items[i]!
      out[i] = { ...item, registration: await doiRegistration(item.doi, fetcher) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker))
  return out
}

/**
 * Queue these versions' DOIs for the sweep, each checked against the rules again. Returns the
 * versions queued.
 */
export async function queueOsfDois(
  db: D1Database,
  prefix: string,
  versionIds: string[],
): Promise<string[]> {
  if (!versionIds.length) return []
  const { results } = await db
    .prepare(
      `INSERT OR IGNORE INTO version_dois (version_id, preprint_id, version)
       SELECT pv.id, pv.preprint_id, pv.version
       FROM preprint_versions pv JOIN preprints p ON p.id = pv.preprint_id
       WHERE pv.id IN (SELECT value FROM json_each(?)) AND ${QUALIFIES}
       RETURNING version_id AS versionId`,
    )
    .bind(JSON.stringify(versionIds), prefix)
    .all<{ versionId: string }>()
  return results.map((r) => r.versionId)
}
