/**
 * Public ORCID records for the trust panel (findings §1.2: "does this author have works, and
 * are they in a related field?" — the check moderators make by hand today).
 *
 * Reads the public API (no key), caches each record in `orcid_cache` (refreshed after a day),
 * and never throws: a moderator should see "ORCID didn't answer", not a broken review screen.
 */
import { eq } from 'drizzle-orm'

import * as schema from '~/db/schema'
import { isValidOrcid } from '~/shared/orcid'

import type { Db } from '../db'
import { now } from '../http'

const TTL_MS = 24 * 60 * 60 * 1000
const ERROR_TTL_MS = 15 * 60 * 1000
const API = 'https://pub.orcid.org/v3.0'

export interface OrcidRecord {
  orcid: string
  name: string | null
  worksCount: number | null
  works: { title: string; year: number | null }[]
  error: string | null
  fetchedAt: string
}

interface WorksResponse {
  group?: {
    'work-summary'?: {
      title?: { title?: { value?: string } }
      'publication-date'?: { year?: { value?: string } } | null
    }[]
  }[]
}

interface PersonResponse {
  name?: {
    'given-names'?: { value?: string } | null
    'family-name'?: { value?: string } | null
    'credit-name'?: { value?: string } | null
  } | null
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'PsyArXiv moderation (psyarxiv.org)' },
    signal: AbortSignal.timeout(6000),
  })
  if (res.status === 404) throw new Error('No such ORCID record')
  if (!res.ok) throw new Error(`ORCID answered ${res.status}`)
  return (await res.json()) as T
}

async function fetchRecord(orcid: string): Promise<Omit<OrcidRecord, 'fetchedAt'>> {
  try {
    const [works, person] = await Promise.all([
      fetchJson<WorksResponse>(`${API}/${orcid}/works`),
      fetchJson<PersonResponse>(`${API}/${orcid}/person`).catch(() => null),
    ])
    const groups = works.group ?? []
    const list = groups
      .map((g) => {
        const s = g['work-summary']?.[0]
        const y = Number(s?.['publication-date']?.year?.value)
        return {
          title: s?.title?.title?.value ?? '(untitled)',
          year: Number.isFinite(y) && y > 0 ? y : null,
        }
      })
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
    const n = person?.name
    const name =
      n?.['credit-name']?.value ??
      ([n?.['given-names']?.value, n?.['family-name']?.value].filter(Boolean).join(' ') || null)
    return { orcid, name, worksCount: groups.length, works: list.slice(0, 10), error: null }
  } catch (err) {
    return {
      orcid,
      name: null,
      worksCount: null,
      works: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * The record, from the cache when there is one. A copy older than a day is still served at once
 * and refreshed in the background (`waitUntil`), so the review screen never waits on ORCID for a
 * record it has seen before. A failed lookup is cached too, briefly, so an ORCID that doesn't
 * answer costs one timeout every few minutes rather than one per page load.
 */
export async function orcidRecord(
  d: Db,
  orcid: string,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<OrcidRecord | null> {
  if (!isValidOrcid(orcid)) return null
  const [cached] = await d
    .select()
    .from(schema.orcidCache)
    .where(eq(schema.orcidCache.orcid, orcid))
  if (cached) {
    const age = Date.now() - new Date(cached.fetchedAt.replace(' ', 'T') + 'Z').getTime()
    const fromCache: OrcidRecord = {
      orcid,
      name: cached.name,
      worksCount: cached.worksCount,
      works: cached.works ?? [],
      error: cached.error,
      fetchedAt: cached.fetchedAt,
    }
    if (age < (cached.error ? ERROR_TTL_MS : TTL_MS)) return fromCache
    if (!cached.error && waitUntil) {
      waitUntil(refresh(d, orcid).catch(() => {}))
      return fromCache
    }
  }
  return refresh(d, orcid)
}

async function refresh(d: Db, orcid: string): Promise<OrcidRecord> {
  const rec = await fetchRecord(orcid)
  const fetchedAt = now()
  const row = {
    orcid,
    name: rec.name,
    worksCount: rec.worksCount,
    works: rec.works,
    error: rec.error,
    fetchedAt,
  }
  await d
    .insert(schema.orcidCache)
    .values(row)
    .onConflictDoUpdate({ target: schema.orcidCache.orcid, set: row })
  return { ...rec, fetchedAt }
}
