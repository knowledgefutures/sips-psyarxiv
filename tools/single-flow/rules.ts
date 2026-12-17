/**
 * How an OSF-era author entry is matched with Crossref's and what it keeps of each (planning:
 * sips/psyarxiv/doi-single-flow.md, decisions of 2026-12-17). Shared by the dry run
 * (measure.ts), the import (import.ts) and the review (review.ts).
 *
 * An OSF-era version's authors are frozen as published, which is what Crossref has (Travis,
 * 2026-12-17): only a verified ORCID iD may be added later.
 *
 * Names: Crossref's, suffix included, except where Crossref has no family name or an
 * "Anonymous", or differs only by case, accents or punctuation (Crossref has "baruch eitam"
 * where ours has "Baruch Eitam"); then ours stays. Affiliations: Crossref's, with its ROR ids,
 * or none: ours came from each author's OSF profile at the import, not from the paper. ORCID iDs:
 * Crossref's, authenticated as Crossref has it; otherwise ours only if verified here (an account
 * or OSF profile signed in with it).
 */
import { nameParts } from '~/shared/names'
import { bareOrcid } from '~/worker/dois/input'

import { nameWords, PARTICLES, type Json } from '../redeposit/plan'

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
  /** As stored: a few OSF imports hold the text "null", which a write clears. */
  orcidStored: string | null
  /** As stored, untrimmed, for the write's guard. */
  affiliationStored: string | null
  affiliation: string | null
  affiliationRor: string | null
  suffix: string | null
  orcidAuthenticated: boolean
  /** Verified here: the entry's person, or the account it belongs to, signed in with that iD. */
  orcidVerified: boolean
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
    orcidStored: (r.orcid as string | null) ?? null,
    affiliationStored: (r.affiliation as string | null) ?? null,
    affiliation: ((r.affiliation as string | null) ?? '').trim() || null,
    affiliationRor: (r.affiliation_ror as string | null) ?? null,
    suffix: (r.suffix as string | null) ?? null,
    orcidAuthenticated: !!r.orcid_authenticated,
    orcidVerified: !!r.orcid_verified,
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
  // The same words split another way between given and family name, or in another order.
  if ([...ag, ...af].sort().join(' ') === [...cg, ...cf].sort().join(' '))
    return 'case_accents_punctuation'
  if (af.join(' ') === cf.join(' ')) {
    if (!ag.length || !cg.length) return 'initials'
    const [short, long] = ag.join('').length <= cg.join('').length ? [ag, cg] : [cg, ag]
    const initials = short.every(
      (w, i) => long[i] !== undefined && w.length <= long[i]!.length && long[i]!.startsWith(w),
    )
    return initials ? 'initials' : 'given_differs'
  }
  // A word in common, a particle ("de", "van") aside, is the same family name spelled another way.
  const core = (ws: string[]) => ws.filter((w) => !PARTICLES.has(w))
  return core(af).some((w) => core(cf).includes(w)) ? 'family_spelling' : 'different_person'
}

/** The redeposit's pairing (`mergeOrcids`): one family-name-and-initial match, else the same place. */
export function pair<
  A extends Pick<Ours, 'given' | 'family'>,
  C extends Pick<Theirs, 'given' | 'family'>,
>(ours: A[], theirs: C[]): { pairs: [A, C][]; ours: A[]; theirs: C[] } {
  // First, each entry whose family name (a word of it, particles aside) and given initial match
  // exactly one entry on the other side, and that one only it.
  const core = (family: string) => {
    const words = nameWords(family).filter((w) => w.length > 1)
    const kept = words.filter((w) => !PARTICLES.has(w))
    return kept.length ? kept : words.length ? [words.join(' ')] : []
  }
  const fits = (a: A, c: C) => {
    const mine = core(a.family)
    const theirsWords = core(c.family)
    return (
      mine.length > 0 &&
      theirsWords.some((w) => mine.includes(w)) &&
      sameGiven(a.given, c.given, true)
    )
  }
  const pairs: [A, C][] = []
  const takenA = new Set<number>()
  const takenC = new Set<number>()
  ours.forEach((a, i) => {
    const mine = theirs.map((c, j) => (fits(a, c) ? j : -1)).filter((j) => j >= 0)
    if (mine.length !== 1) return
    const j = mine[0]!
    if (ours.filter((x) => fits(x, theirs[j]!)).length !== 1) return
    pairs.push([a, theirs[j]!])
    takenA.add(i)
    takenC.add(j)
  })
  // Then what is left on both sides, in order, when as many are left on each side: each such
  // pair whose given names agree (a family name changed, or spelled another way), or, where one
  // side has no given name, whose names share a word. Anything else stays unmatched, so one
  // person's name or iD never lands on another's entry.
  const restA = ours.map((a, i) => [a, i] as const).filter(([, i]) => !takenA.has(i))
  const restC = theirs.map((c, j) => [c, j] as const).filter(([, j]) => !takenC.has(j))
  if (restA.length === restC.length) {
    const words = (x: { given: string; family: string }) =>
      nameWords(`${x.given} ${x.family}`).filter((w) => w.length > 1 && !PARTICLES.has(w))
    restA.forEach(([a, i], k) => {
      const [c, j] = restC[k]!
      const ok =
        sameGiven(a.given, c.given, false) ||
        ((!nameWords(a.given).length || !nameWords(c.given).length) &&
          words(a).some((w) => words(c).includes(w)))
      if (!ok) return
      pairs.push([a, c])
      takenA.add(i)
      takenC.add(j)
    })
  }
  return {
    pairs,
    ours: ours.filter((_, i) => !takenA.has(i)),
    theirs: theirs.filter((_, j) => !takenC.has(j)),
  }
}

/** Titles and list numbers some entries carry before the given name ("Dr.", "4."). */
const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'professor', 'sir'])

/**
 * Given names that can be one person's: the same first letter (titles and numbering aside), or a
 * word in common ("Melissa" and "Kit Melissa"). With `lenient`, a missing one agrees with any.
 */
export function sameGiven(a: string, b: string, lenient: boolean): boolean {
  const ia = initial(a)
  const ib = initial(b)
  if (!ia || !ib) return lenient
  if (ia === ib) return true
  const wa = nameWords(a).filter((w) => w.length > 1 && !TITLES.has(w))
  return nameWords(b).some((w) => w.length > 1 && wa.includes(w))
}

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
): { entry: Entry; nameKept: null | 'trivial' | 'crossref_unusable'; otherFamily: boolean } {
  const cls = nameClass(a, c)
  // Nothing to take: no family name, an "Anonymous" (or "Anonymousa"), or only one part of a name
  // ours has in full ("Yinqing" for "Yinqing Zheng").
  const unusable =
    !c.family ||
    /anonymous/i.test(`${c.given} ${c.family}`) ||
    (!c.given && !!a.given && !!a.family)
  const nameKept =
    cls === 'identical'
      ? null
      : cls === 'case_accents_punctuation'
        ? 'trivial'
        : unusable
          ? 'crossref_unusable'
          : null
  const takeName = cls !== 'identical' && nameKept === null
  const [first, ...more] = c.affiliations
  const entry: Entry = {
    name: takeName ? [c.given, c.family].filter(Boolean).join(' ') : a.name,
    givenName: takeName ? c.given || null : a.givenName,
    familyName: takeName ? c.family : a.familyName,
    suffix: nameKept === 'crossref_unusable' ? a.suffix : c.suffix,
    orcid: c.orcid ?? (a.orcidVerified ? a.orcid : null),
    orcidAuthenticated: c.orcid ? c.authenticated : false,
    affiliation: first?.name ?? null,
    affiliationRor: first?.ror ?? null,
    moreAffiliations: more.length
      ? JSON.stringify(more.map((m) => ({ name: m.name, ...(m.ror ? { ror: m.ror } : {}) })))
      : null,
  }
  return { entry, nameKept, otherFamily: takeName && cls === 'different_person' }
}

/**
 * An entry with no Crossref author to take from (its version has no usable Crossref record, or
 * the two lists don't pair it): its name stays, and what the import guessed goes: the OSF-profile
 * affiliation, and an ORCID iD not verified here.
 */
export function unguessed(a: Ours): Entry {
  return {
    name: a.name,
    givenName: a.givenName,
    familyName: a.familyName,
    suffix: a.suffix,
    orcid: a.orcidVerified ? a.orcid : null,
    orcidAuthenticated: a.orcidAuthenticated,
    affiliation: null,
    affiliationRor: null,
    moreAffiliations: null,
  }
}

/** Whether the entry changes at all. */
export function changed(a: Ours, e: Entry): boolean {
  return (
    e.name !== a.name ||
    e.givenName !== a.givenName ||
    e.familyName !== a.familyName ||
    e.suffix !== a.suffix ||
    e.orcid !== a.orcidStored ||
    e.orcidAuthenticated !== a.orcidAuthenticated ||
    e.affiliation !== a.affiliationStored ||
    e.affiliationRor !== a.affiliationRor ||
    e.moreAffiliations !== a.moreAffiliations
  )
}
