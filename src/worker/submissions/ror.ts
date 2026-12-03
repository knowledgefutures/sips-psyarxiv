/**
 * ROR (Research Organization Registry) for author affiliations: suggestions
 * as an author types, and a best match for affiliations pasted in a list. Read from ROR's public
 * API (no key) through the edge cache, so a repeated query costs nothing. A local copy of ROR's
 * data dump would answer faster; the API keeps this small until we know it is too slow.
 */
export const ROR_ID = /^https:\/\/ror\.org\/0[a-z0-9]{6}[0-9]{2}$/

export interface RorOrg {
  id: string
  name: string
  country: string | null
}

interface RorItem {
  id: string
  names: { value: string; types: string[] }[]
  locations?: { geonames_details?: { country_name?: string } }[]
}

export function toOrg(it: RorItem): RorOrg {
  const name =
    it.names.find((n) => n.types.includes('ror_display'))?.value ?? it.names[0]?.value ?? it.id
  return { id: it.id, name, country: it.locations?.[0]?.geonames_details?.country_name ?? null }
}

const API = 'https://api.ror.org/v2/organizations'
/** ROR is a suggestion, never a requirement: a slow answer is treated as none. */
const ROR_TIMEOUT_MS = 4000

/**
 * ROR's advanced query for what has been typed so far: every word, the last one as a prefix, so
 * "university of amst" already finds the University of Amsterdam. Query syntax is stripped.
 */
export function prefixQuery(q: string): string | null {
  const words = q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
  if (!words.length) return null
  const last = words.pop()!
  return `names.value:(${[...words, `${last}*`].join(' AND ')})`
}

/** How well a name matches what was typed: the name starting with it, then containing it. */
export function rank(name: string, q: string): number {
  const n = name.toLowerCase()
  const t = q.toLowerCase().trim()
  return n.startsWith(t) ? 0 : n.includes(t) ? 1 : 2
}

/** Organizations whose names match what the author typed, best first. */
export async function searchRor(q: string): Promise<RorOrg[]> {
  const adv = prefixQuery(q)
  // In order of preference: universities and the like (where most authors are), any
  // organization, then ROR's plain search for whole words.
  const urls = [
    ...(adv
      ? [
          `${API}?query.advanced=${encodeURIComponent(`${adv} AND types:education`)}`,
          `${API}?query.advanced=${encodeURIComponent(adv)}`,
        ]
      : []),
    `${API}?query=${encodeURIComponent(q)}`,
  ]
  const lists = await Promise.all(
    urls.map(async (u) => {
      const res = await fetch(u, { signal: AbortSignal.timeout(ROR_TIMEOUT_MS) }).catch(() => null)
      if (!res?.ok) return []
      const data = (await res.json()) as { items?: RorItem[] }
      return (data.items ?? []).map(toOrg)
    }),
  )
  // Each organization once, the closest names first; ties keep the order above. Names that
  // don't contain the text are dropped when there are enough that do.
  const seen = new Set<string>()
  const merged = lists
    .flat()
    .filter((o) => !seen.has(o.id) && seen.add(o.id))
    .map((o, i) => ({ o, i, r: rank(o.name, q) }))
  merged.sort((a, b) => a.r - b.r || a.i - b.i)
  const close = merged.filter((m) => m.r < 2)
  return (close.length >= 3 ? close : merged).slice(0, 8).map((m) => m.o)
}

/**
 * The organization ROR is confident a free-text affiliation names ("Dept. of Psychology,
 * University of Amsterdam"), or null. ROR marks at most one result `chosen`.
 */
export async function matchRor(affiliation: string): Promise<RorOrg | null> {
  const res = await fetch(`${API}?affiliation=${encodeURIComponent(affiliation)}`, {
    signal: AbortSignal.timeout(ROR_TIMEOUT_MS),
  }).catch(() => null)
  if (!res?.ok) return null
  const data = (await res.json()) as { items?: { chosen: boolean; organization: RorItem }[] }
  const hit = (data.items ?? []).find((i) => i.chosen)
  return hit ? toOrg(hit.organization) : null
}
