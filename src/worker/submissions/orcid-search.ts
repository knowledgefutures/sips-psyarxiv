// ORCID's public search for the Authors step, the query Doily's form sends, cached an hour per colo.
import { isValidOrcid, normalizeOrcid } from '~/shared/orcid'
import type { OrcidPerson } from '~/shared/submission'

import { orcidNameParts } from './people'

const API = 'https://pub.orcid.org/v3.0/expanded-search/'
const TTL_SECONDS = 60 * 60
const ROWS = 8
const ORCID_IN_TEXT = /(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i

export interface ExpandedResult {
  'orcid-id'?: string | null
  'given-names'?: string | null
  'family-names'?: string | null
  'institution-name'?: string[] | null
}

/** The query for ORCID: an iD anywhere in the text names one record; otherwise the words typed. */
export function orcidQuery(text: string): string | null {
  const id = normalizeOrcid(text) ?? ORCID_IN_TEXT.exec(text)?.[1]?.toUpperCase()
  if (id) return isValidOrcid(id) ? `orcid:${id}` : null
  // Solr syntax would change the search or break it, so only letters, digits, and apostrophes stay.
  const words = text.replace(/[^\p{L}\p{N}'’.]+/gu, ' ').trim()
  return words.length >= 3 ? words.slice(0, 200) : null
}

/** ORCID's answer as people to pick from; a record with no valid iD is left out. */
export function orcidPeople(body: { 'expanded-result'?: ExpandedResult[] | null }): OrcidPerson[] {
  const out: OrcidPerson[] = []
  for (const r of body['expanded-result'] ?? []) {
    const orcid = r['orcid-id']?.trim().toUpperCase() ?? ''
    if (!isValidOrcid(orcid) || out.some((p) => p.orcid === orcid)) continue
    const parts = orcidNameParts(r['given-names'], r['family-names'])
    out.push({
      orcid,
      givenName: parts?.givenName ?? null,
      familyName: parts?.familyName ?? null,
      institutions: [
        ...new Set((r['institution-name'] ?? []).map((i) => i.trim()).filter(Boolean)),
      ].slice(0, 3),
    })
  }
  return out
}

/** People in ORCID matching the text; null when ORCID did not answer. */
export async function searchOrcid(text: string): Promise<OrcidPerson[] | null> {
  const q = orcidQuery(text)
  if (!q) return []
  const url = `${API}?${new URLSearchParams({ q, rows: String(ROWS) })}`
  const key = new Request(
    `https://cache.psyarxiv.internal/orcid-search/v1?q=${encodeURIComponent(q.toLowerCase())}`,
  )
  const cache =
    typeof caches === 'undefined' ? null : (caches as unknown as { default: Cache }).default
  const hit = await cache?.match(key)
  if (hit) return (await hit.json()) as OrcidPerson[]

  let people: OrcidPerson[]
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'PsyArXiv submissions (psyarxiv.org)' },
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) {
      // Every lookup failed from 2026-12-06 while the same request from elsewhere worked: say what
      // ORCID answered, so a refusal (403/429) and an outage can be told apart.
      const body = (await res.text().catch(() => '')).slice(0, 200)
      console.warn(`[orcid] search answered ${res.status}: ${body}`)
      return null
    }
    people = orcidPeople((await res.json()) as { 'expanded-result'?: ExpandedResult[] | null })
  } catch (err) {
    const why = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : String(err)
    console.warn(`[orcid] search failed: ${why}`)
    return null
  }
  await cache?.put(
    key,
    new Response(JSON.stringify(people), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${TTL_SECONDS}` },
    }),
  )
  return people
}
