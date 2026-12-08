/**
 * Filling in authors on the Authors step: the name and current affiliation
 * on a public ORCID record, and people already in the catalog. Neither gives an email address:
 * ORCID shows one only when its owner made it public, which is rare, so we don't ask.
 */
import type { NameParts } from '~/shared/names'
import type { AuthorSuggestion } from '~/shared/submission'

import { containsPattern } from '../like'

const API = 'https://pub.orcid.org/v3.0'
const TTL_SECONDS = 24 * 60 * 60

export interface PersonResponse {
  name?: {
    'given-names'?: { value?: string } | null
    'family-name'?: { value?: string } | null
    'credit-name'?: { value?: string } | null
  } | null
}

export interface EmploymentsResponse {
  'affiliation-group'?: {
    summaries?: {
      'employment-summary'?: {
        organization?: { name?: string } | null
        'end-date'?: unknown
      } | null
    }[]
  }[]
}

async function getJson<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'PsyArXiv submissions (psyarxiv.org)' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) return null
  return (await res.json()) as T
}

/** Name as the person publishes it (ORCID's credit name), else given and family names. */
export function orcidName(p: PersonResponse | null): string | null {
  const n = p?.name
  const credit = n?.['credit-name']?.value?.trim()
  if (credit) return credit
  return [n?.['given-names']?.value, n?.['family-name']?.value].filter(Boolean).join(' ') || null
}

/** ORCID's given and family names; given names alone are a single name, kept as a family name. */
export function orcidNameParts(
  given: string | null | undefined,
  family: string | null | undefined,
): NameParts | null {
  const g = given?.trim() || null
  const f = family?.trim() || null
  if (f) return { givenName: g, familyName: f }
  return g ? { givenName: null, familyName: g } : null
}

/** The current employer: the most recent employment with no end date, else the most recent. */
export function orcidAffiliation(e: EmploymentsResponse | null): string | null {
  const all = (e?.['affiliation-group'] ?? [])
    .flatMap((g) => g.summaries ?? [])
    .map((s) => s['employment-summary'])
    .filter((s) => !!s?.organization?.name)
  const current = all.find((s) => !s!['end-date']) ?? all[0]
  return current?.organization?.name?.trim() || null
}

/** The ORCID record as an author, kept for a day in the colo's cache. */
export async function orcidAuthor(orcid: string, timeoutMs = 6000): Promise<AuthorSuggestion> {
  const key = new Request(`https://cache.psyarxiv.internal/orcid-author/v2/${orcid}`)
  const cache =
    typeof caches === 'undefined' ? null : (caches as unknown as { default: Cache }).default
  const hit = await cache?.match(key)
  if (hit) return (await hit.json()) as AuthorSuggestion

  const [person, jobs] = await Promise.all([
    getJson<PersonResponse>(`${API}/${orcid}/person`, timeoutMs).catch(() => null),
    getJson<EmploymentsResponse>(`${API}/${orcid}/employments`, timeoutMs).catch(() => null),
  ])
  const parts = orcidNameParts(
    person?.name?.['given-names']?.value,
    person?.name?.['family-name']?.value,
  )
  const out: AuthorSuggestion = {
    orcid,
    name: orcidName(person),
    givenName: parts?.givenName ?? null,
    familyName: parts?.familyName ?? null,
    affiliation: orcidAffiliation(jobs),
  }
  // Only a record that answered is kept, so a slow ORCID doesn't stick for a day.
  if (person && cache) {
    await cache.put(
      key,
      new Response(JSON.stringify(out), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${TTL_SECONDS}` },
      }),
    )
  }
  return out
}

/** The LIKE patterns for a name search: each word of two letters or more, at most four. */
export function nameWords(q: string): string[] {
  return q
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[%_\\]/g, ''))
    .filter((w) => w.length >= 2)
    .slice(0, 4)
}

/**
 * People in the catalog whose name has each typed word, or whose ORCID iD is the one typed.
 * People with an ORCID iD come first, since that is what tells namesakes apart.
 */
export async function searchPeople(
  db: D1Database,
  raw: string | undefined,
): Promise<AuthorSuggestion[]> {
  const q = (raw ?? '').trim()
  if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(q)) {
    const r = await db
      .prepare(
        `SELECT name, given_name AS givenName, family_name AS familyName, orcid, affiliation
         FROM people WHERE orcid = ? GROUP BY name, coalesce(affiliation, '') LIMIT 5`,
      )
      .bind(q.toUpperCase())
      .all<AuthorSuggestion>()
    return r.results
  }
  const words = nameWords(q)
  if (!words.length || q.length < 3) return []
  const r = await db
    .prepare(
      `SELECT name, given_name AS givenName, family_name AS familyName, orcid, affiliation
       FROM people WHERE ${words.map(() => 'name LIKE ?').join(' AND ')}
       GROUP BY name, coalesce(orcid, ''), coalesce(affiliation, '')
       ORDER BY orcid IS NULL, length(name), name
       LIMIT 8`,
    )
    .bind(...words.map((w) => containsPattern(w)))
    .all<AuthorSuggestion>()
  return r.results
}
