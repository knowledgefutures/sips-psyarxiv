/**
 * How an OSF-era author entry is matched with Crossref's and what it keeps of each (planning:
 * sips/psyarxiv/doi-single-flow.md, decisions of 2026-12-17). Shared by the dry run
 * (measure.ts), the import (import.ts) and the review (review.ts).
 *
 * Names: Crossref's, except where the family name is another one (no word in common), where
 * Crossref's given name starts with another letter, or where Crossref has no family name or an
 * "Anonymous"; then ours stays. A difference of case, accents or punctuation alone keeps ours too,
 * so a page doesn't change for nothing (Crossref has "baruch eitam" where ours has "Baruch Eitam").
 * Affiliations: Crossref's where it has one, with its ROR id and any further ones; ours
 * otherwise. ORCID iDs: Crossref's where it has one, authenticated as Crossref has it; ours
 * otherwise.
 */
import { nameParts } from '~/shared/names'
import { bareOrcid } from '~/worker/dois/input'

import { nameWords, type Json } from '../redeposit/plan'

/** An author entry as PsyArXiv holds it (`version_authors`). */
export interface Ours {
  position: number
  name: string
  given: string
  family: string
  /** As stored, for writing back unchanged. */
  givenName: string | null
  familyName: string | null
  orcid: string | null
  affiliation: string | null
  affiliationRor: string | null
  suffix: string | null
  orcidAuthenticated: boolean
  moreAffiliations: string | null
}

/** A person in Crossref's record (Doily's copy of the deposit input). */
export interface Theirs {
  given: string
  family: string
  suffix: string | null
  orcid: string | null
  authenticated: boolean
  affiliations: { name: string; ror: string | null; idType: string | null }[]
}

export function ours(r: Record<string, unknown>): Ours {
  const name = String(r.name ?? '')
  const p = nameParts({
    name,
    givenName: (r.given_name as string | null) ?? null,
    familyName: (r.family_name as string | null) ?? null,
  })
  return {
    position: Number(r.position ?? 0),
    name,
    given: p.givenName ?? '',
    family: p.familyName,
    givenName: (r.given_name as string | null) ?? null,
    familyName: (r.family_name as string | null) ?? null,
    orcid: bareOrcid((r.orcid as string | null) ?? null),
    affiliation: ((r.affiliation as string | null) ?? '').trim() || null,
    affiliationRor: (r.affiliation_ror as string | null) ?? null,
    suffix: (r.suffix as string | null) ?? null,
    orcidAuthenticated: !!r.orcid_authenticated,
    moreAffiliations: (r.more_affiliations as string | null) ?? null,
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** `&amp;` and the like, which a few of COS's names carry, as the characters. */
export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** The people (authors) of a Crossref record, and what else it lists. */
export function theirs(input: Json): {
  people: Theirs[]
  organizations: number
  otherRoles: number
} {
  const people: Theirs[] = []
  let organizations = 0
  let otherRoles = 0
  for (const c of (input.contributors as Json[] | undefined) ?? []) {
    if (c.kind !== 'person') {
      organizations++
      continue
    }
    if ((c.role ?? 'author') !== 'author') {
      otherRoles++
      continue
    }
    const affiliations = ((c.affiliations as unknown[] | undefined) ?? [])
      .map((a) =>
        typeof a === 'string'
          ? { name: a, ror: null, idType: null }
          : {
              name: String((a as Json).name ?? ''),
              idType: ((a as Json).idType as string | undefined) ?? null,
              ror: (a as Json).idType === 'ror' ? String((a as Json).id ?? '') || null : null,
            },
      )
      .map((a) => ({ ...a, name: decode(a.name).trim() }))
      .filter((a) => a.name)
    people.push({
      given: decode(String(c.givenName ?? '')).trim(),
      family: decode(String(c.familyName ?? '')).trim(),
      suffix: c.suffix ? decode(String(c.suffix)).trim() || null : null,
      orcid: bareOrcid((c.orcid as string | undefined) ?? null),
      authenticated: !!c.orcidAuthenticated,
      affiliations,
    })
  }
  return { people, organizations, otherRoles }
}

/** Case, accents and punctuation aside. */
export const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export type NameClass =
  | 'identical'
  | 'case_accents_punctuation'
  | 'degree_or_suffix'
  | 'initials'
  | 'given_differs'
  | 'family_spelling'
  | 'different_person'

export function nameClass(
  a: Pick<Ours, 'given' | 'family'>,
  c: Pick<Theirs, 'given' | 'family'>,
): NameClass {
  if (a.given === c.given && a.family === c.family) return 'identical'
  if (fold(a.given) === fold(c.given) && fold(a.family) === fold(c.family))
    return 'case_accents_punctuation'
  const ag = nameWords(a.given)
  const cg = nameWords(c.given)
  const af = nameWords(a.family)
  const cf = nameWords(c.family)
  if (ag.join(' ') === cg.join(' ') && af.join(' ') === cf.join(' ')) return 'degree_or_suffix'
  // The same words split another way between given and family name.
  if ([...ag, ...af].join(' ') === [...cg, ...cf].join(' ')) return 'case_accents_punctuation'
  if (af.join(' ') === cf.join(' ')) {
    if (!ag.length || !cg.length) return 'initials'
    const [short, long] = ag.join('').length <= cg.join('').length ? [ag, cg] : [cg, ag]
    const initials = short.every(
      (w, i) => long[i] !== undefined && w.length <= long[i]!.length && long[i]!.startsWith(w),
    )
    return initials ? 'initials' : 'given_differs'
  }
  return af.some((w) => cf.includes(w)) ? 'family_spelling' : 'different_person'
}

/** The redeposit's pairing (`mergeOrcids`): one family-name-and-initial match, else the same place. */
export function pair<
  A extends Pick<Ours, 'given' | 'family'>,
  C extends Pick<Theirs, 'given' | 'family'>,
>(ours: A[], theirs: C[]): { pairs: [A, C][]; ours: A[]; theirs: C[] } {
  const left = new Set(theirs.map((_, i) => i))
  const pairs: [A, C][] = []
  const unmatched: A[] = []
  ours.forEach((a, i) => {
    const words = nameWords(a.family).filter((w) => w.length > 1)
    const initial = nameWords(a.given)[0]?.[0]
    const fits = (c: C) =>
      words.length > 0 &&
      nameWords(c.family).some((w) => words.includes(w)) &&
      (!initial || !nameWords(c.given)[0] || nameWords(c.given)[0]![0] === initial)
    const match = [...left].filter((j) => fits(theirs[j]!))
    let j = match.length === 1 ? match[0] : undefined
    if (j === undefined && ours.length === theirs.length && left.has(i)) j = i
    if (j === undefined) {
      unmatched.push(a)
      return
    }
    left.delete(j)
    pairs.push([a, theirs[j]!])
  })
  return { pairs, ours: unmatched, theirs: [...left].map((j) => theirs[j]!) }
}

/** Titles and list numbers some entries carry before the given name ("Dr.", "4."). */
const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'professor', 'sir'])

/** The given name's first letter, titles and numbering aside. */
export function initial(given: string): string | undefined {
  return nameWords(given).find((w) => !TITLES.has(w) && !/^\d+$/.test(w))?.[0]
}

/** What an entry becomes: the columns of `version_authors` the import may write. */
export interface Entry {
  name: string
  givenName: string | null
  familyName: string | null
  suffix: string | null
  orcid: string | null
  orcidAuthenticated: boolean
  affiliation: string | null
  affiliationRor: string | null
  moreAffiliations: string | null
}

export type Kept = 'name' | 'affiliation' | 'orcid'

/** The entry by the rules above, and which parts stayed ours (and why, for names). */
export function merge(
  a: Ours,
  c: Theirs,
): {
  entry: Entry
  nameKept: null | 'trivial' | 'other_family' | 'other_given' | 'crossref_unusable'
} {
  const cls = nameClass(a, c)
  const unusable = !c.family || /\banonymous\b/i.test(`${c.given} ${c.family}`)
  const otherGiven = cls === 'given_differs' && initial(a.given) !== initial(c.given)
  const nameKept =
    cls === 'identical'
      ? null
      : cls === 'case_accents_punctuation'
        ? 'trivial'
        : unusable
          ? 'crossref_unusable'
          : cls === 'different_person'
            ? 'other_family'
            : otherGiven
              ? 'other_given'
              : null
  const takeName = cls !== 'identical' && nameKept === null
  const [first, ...more] = c.affiliations
  const entry: Entry = {
    name: takeName ? [c.given, c.family].filter(Boolean).join(' ') : a.name,
    givenName: takeName ? c.given || null : a.givenName,
    familyName: takeName ? c.family : a.familyName,
    suffix: takeName || cls === 'identical' ? c.suffix : a.suffix,
    orcid: c.orcid ?? a.orcid,
    orcidAuthenticated: c.orcid ? c.authenticated : a.orcidAuthenticated,
    affiliation: first ? first.name : a.affiliation,
    affiliationRor: first ? (first.ror ?? null) : a.affiliationRor,
    moreAffiliations: first
      ? more.length
        ? JSON.stringify(more.map((m) => ({ name: m.name, ...(m.ror ? { ror: m.ror } : {}) })))
        : null
      : a.moreAffiliations,
  }
  return { entry, nameKept }
}

/** Whether the entry changes at all. */
export function changed(a: Ours, e: Entry): boolean {
  return (
    e.name !== a.name ||
    e.givenName !== a.givenName ||
    e.familyName !== a.familyName ||
    e.suffix !== a.suffix ||
    e.orcid !== a.orcid ||
    e.orcidAuthenticated !== a.orcidAuthenticated ||
    e.affiliation !== a.affiliation ||
    e.affiliationRor !== a.affiliationRor ||
    e.moreAffiliations !== a.moreAffiliations
  )
}
