/**
 * The dry run for one DOI flow (planning: sips/psyarxiv/doi-single-flow.md, step 2): how far
 * Crossref's records of the OSF-era DOIs (Doily's copy) differ from what PsyArXiv holds for the
 * same versions, before Crossref's author lists are imported. Reads local copies only; writes
 * nothing anywhere else.
 *
 *   node --import ./tools/redeposit/register.mjs tools/single-flow/measure.ts \
 *     --psyarxiv px.db --doily doily.db --out <dir>
 *
 * Writes <dir>/summary.json, <dir>/summary.md and one CSV of examples per class.
 *
 * Each OSF-era version is compared with the Crossref record that describes it: its own
 * `_v<n>` DOI, or for the latest version with none, the base (a pre-versioning preprint's plain
 * DOI). Authors are paired by the redeposit's rules (`mergeOrcids`: a family name sharing a word
 * and the same given initial, or the same place when both lists are as long).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

import { nameParts } from '~/shared/names'
import { bareOrcid } from '~/worker/dois/input'

import { isStripped, nameWords, roleOf, type Json } from '../redeposit/plan'

const { values } = parseArgs({
  options: {
    psyarxiv: { type: 'string' },
    doily: { type: 'string' },
    out: { type: 'string' },
    prefix: { type: 'string', default: '10.31234' },
  },
})
if (!values.psyarxiv || !values.doily || !values.out) {
  console.error('usage: measure.ts --psyarxiv px.db --doily doily.db --out <dir>')
  process.exit(1)
}
const out = values.out
mkdirSync(out, { recursive: true })
const prefix = values.prefix!.toLowerCase()
const OSF_DOI = /^10\.\d{4,9}\/osf\.io\/([a-z0-9]+)(?:_v(\d+))?$/

const px = new DatabaseSync(values.psyarxiv, { readOnly: true })
const dl = new DatabaseSync(values.doily, { readOnly: true })

// --- Crossref's records, by preprint and role ------------------------------------------------

interface Dep {
  doi: string
  url: string
  input: Json
  unmapped: string[]
}
const deps = (
  dl
    .prepare(
      `SELECT lower(doi) AS doi, url, input, unmapped FROM deposit
       WHERE mode = 'live' AND lower(doi) LIKE ?
         AND (status = 'registered' OR imported_at IS NOT NULL OR first_registered_at IS NOT NULL)`,
    )
    .all(`${prefix}/osf.io/%`) as {
    doi: string
    url: string
    input: string
    unmapped: string | null
  }[]
).map(
  (r): Dep => ({
    doi: r.doi,
    url: r.url,
    input: JSON.parse(r.input) as Json,
    unmapped: r.unmapped ? (JSON.parse(r.unmapped) as string[]) : [],
  }),
)

const byPreprint = new Map<string, { base?: Dep; versions: Map<number, Dep> }>()
let roleless = 0
for (const d of deps) {
  const m = OSF_DOI.exec(d.doi)
  if (!m) continue
  const id = m[1]!
  const role = roleOf(d.url, id)
  if (!role || (m[2] && (role.kind !== 'version' || role.version !== Number(m[2])))) {
    roleless++
    continue
  }
  const e = byPreprint.get(id) ?? { versions: new Map() }
  if (role.kind === 'base') {
    // The plain DOI over any other base.
    if (!e.base || d.doi === `${prefix}/osf.io/${id}`) e.base = d
  } else if (!e.versions.has(role.version) || d.doi === `${prefix}/osf.io/${id}_v${role.version}`) {
    e.versions.set(role.version, d)
  }
  byPreprint.set(id, e)
}

// --- PsyArXiv's versions -----------------------------------------------------------------------

interface Version {
  id: string
  preprintId: string
  version: number
  state: string
  preprintState: string
  purged: number
  licenseId: string | null
  language: string | null
  licenseUrl: string | null
  latest: number
}
const versions = px
  .prepare(
    `SELECT v.id, v.preprint_id AS preprintId, v.version, v.state, p.state AS preprintState,
       p.purged_at IS NOT NULL AS purged, v.license_id AS licenseId, v.language,
       l.url AS licenseUrl,
       (SELECT max(x.version) FROM preprint_versions x WHERE x.preprint_id = v.preprint_id) AS latest
     FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
     LEFT JOIN licenses l ON l.id = coalesce(v.license_id, p.license_id)
     WHERE p.source = 'osf'`,
  )
  .all() as unknown as Version[]

const ownAuthors = px.prepare(
  `SELECT name, given_name, family_name, orcid, affiliation, affiliation_ror
   FROM version_authors WHERE version_id = ? ORDER BY position`,
)
const catalogAuthors = px.prepare(
  `SELECT pe.name, pe.given_name, pe.family_name, pe.orcid, pe.affiliation, NULL AS affiliation_ror
   FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
   WHERE pa.preprint_id = ? ORDER BY pa.position`,
)

interface Ours {
  name: string
  given: string
  family: string
  orcid: string | null
  affiliation: string | null
}
interface Theirs {
  given: string
  family: string
  orcid: string | null
  affiliations: string[]
  ror: boolean
  authenticated: boolean
}

// --- Classifying ---------------------------------------------------------------------------------

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

type NameClass =
  | 'identical'
  | 'case_accents_punctuation'
  | 'degree_or_suffix'
  | 'initials'
  | 'given_differs'
  | 'family_spelling'
  | 'different_person'

function nameClass(a: Ours, c: Theirs): NameClass {
  if (a.given === c.given && a.family === c.family) return 'identical'
  if (fold(a.given) === fold(c.given) && fold(a.family) === fold(c.family))
    return 'case_accents_punctuation'
  const ag = nameWords(a.given)
  const cg = nameWords(c.given)
  const af = nameWords(a.family)
  const cf = nameWords(c.family)
  if (ag.join(' ') === cg.join(' ') && af.join(' ') === cf.join(' ')) return 'degree_or_suffix'
  // Whole name the same with the words split differently between given and family.
  if ([...ag, ...af].join(' ') === [...cg, ...cf].join(' ')) return 'case_accents_punctuation'
  const sameFamily = af.join(' ') === cf.join(' ')
  if (sameFamily) {
    const short = ag.length && cg.length ? (ag.join('').length <= cg.join('').length ? ag : cg) : []
    const long = short === ag ? cg : ag
    const initials =
      short.length > 0 &&
      short.every(
        (w, i) => long[i] !== undefined && w.length <= long[i]!.length && long[i]!.startsWith(w),
      )
    return initials || !ag.length || !cg.length ? 'initials' : 'given_differs'
  }
  return af.some((w) => cf.includes(w)) ? 'family_spelling' : 'different_person'
}

type AffClass = 'none' | 'same' | 'crossref_only' | 'ours_only' | 'different'
function affClass(a: Ours, c: Theirs): AffClass {
  const ours = a.affiliation ? fold(a.affiliation) : ''
  const theirs = c.affiliations.map(fold).filter(Boolean)
  if (!ours && !theirs.length) return 'none'
  if (!ours) return 'crossref_only'
  if (!theirs.length) return 'ours_only'
  return theirs.includes(ours) ? 'same' : 'different'
}

type OrcidClass = 'none' | 'same' | 'crossref_only' | 'ours_only' | 'different'
function orcidClass(a: Ours, c: Theirs): OrcidClass {
  if (!a.orcid && !c.orcid) return 'none'
  if (!a.orcid) return 'crossref_only'
  if (!c.orcid) return 'ours_only'
  return a.orcid === c.orcid ? 'same' : 'different'
}

/** The redeposit's pairing: one family-name-and-initial match, else the same place. */
function pair(
  ours: Ours[],
  theirs: Theirs[],
): { pairs: [Ours, Theirs][]; ours: Ours[]; theirs: Theirs[] } {
  const left = new Set(theirs.map((_, i) => i))
  const pairs: [Ours, Theirs][] = []
  const unmatched: Ours[] = []
  ours.forEach((a, i) => {
    const words = nameWords(a.family).filter((w) => w.length > 1)
    const initial = nameWords(a.given)[0]?.[0]
    const fits = (c: Theirs) =>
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

// --- Counting ------------------------------------------------------------------------------------

const count = <K extends string>() => ({}) as Record<K, number>
const bump = <K extends string>(o: Record<K, number>, k: K, n = 1) => {
  o[k] = (o[k] ?? 0) + n
}
const examples = new Map<string, string[][]>()
const example = (kind: string, row: (string | number | null)[]) => {
  const list = examples.get(kind) ?? []
  if (list.length < 20) list.push(row.map((v) => String(v ?? '')))
  examples.set(kind, list)
}

const summary = {
  crossrefRecords: deps.length,
  crossrefRecordsWithoutRole: roleless,
  osfVersions: versions.length,
  versions: count<
    | 'compared'
    | 'no_crossref_record'
    | 'withdrawn_compared'
    | 'purged'
    | 'stripped_record'
    | 'lossy_record'
  >(),
  ownRecord: count<'has' | 'missing' | 'missing_license' | 'missing_language'>(),
  authors: count<'pairs' | 'crossref_unmatched' | 'ours_unmatched' | 'count_differs_versions'>(),
  names: count<NameClass>(),
  affiliations: count<AffClass>(),
  orcids: count<OrcidClass>(),
  changedVersions: count<
    'names' | 'affiliations' | 'orcids' | 'authors_added_or_dropped' | 'any' | 'none'
  >(),
  noPlace: count<string>(),
  license: count<'same' | 'crossref_none' | 'ours_none' | 'different' | 'both_none'>(),
}
const biggest: { version: string; doi: string; score: number; detail: string }[] = []

for (const v of versions) {
  if (v.purged) {
    bump(summary.versions, 'purged')
    continue
  }
  const e = byPreprint.get(v.preprintId.toLowerCase())
  const d = e?.versions.get(v.version) ?? (v.version === v.latest ? e?.base : undefined)
  if (!d) {
    bump(summary.versions, 'no_crossref_record')
    continue
  }
  if (isStripped(d.input)) {
    bump(summary.versions, 'stripped_record')
    continue
  }
  if (d.unmapped.length) bump(summary.versions, 'lossy_record')
  bump(summary.versions, 'compared')
  if (v.state !== 'published' || v.preprintState !== 'published')
    bump(summary.versions, 'withdrawn_compared')

  const own = ownAuthors.all(v.id) as unknown as Record<string, string | null>[]
  if (own.length) {
    bump(summary.ownRecord, 'has')
    if (!v.licenseId) bump(summary.ownRecord, 'missing_license')
    if (!v.language) bump(summary.ownRecord, 'missing_language')
  } else bump(summary.ownRecord, 'missing')
  const rows = own.length
    ? own
    : (catalogAuthors.all(v.preprintId) as unknown as Record<string, string | null>[])
  const ours: Ours[] = rows.map((r) => {
    const p = nameParts({ name: r.name!, givenName: r.given_name, familyName: r.family_name })
    return {
      name: r.name!,
      given: p.givenName ?? '',
      family: p.familyName,
      orcid: bareOrcid(r.orcid ?? null),
      affiliation: r.affiliation?.trim() || null,
    }
  })
  const contributors = (d.input.contributors as Json[] | undefined) ?? []
  const theirs: Theirs[] = []
  for (const c of contributors) {
    if (c.kind !== 'person') {
      bump(summary.noPlace, 'contributor_organization')
      continue
    }
    if ((c.role ?? 'author') !== 'author') {
      bump(summary.noPlace, `contributor_role_${String(c.role)}`)
      continue
    }
    const affs = ((c.affiliations as unknown[] | undefined) ?? []).map((a) =>
      typeof a === 'string' ? { name: a } : (a as { name?: string; idType?: string; id?: string }),
    )
    if (affs.length > 1) bump(summary.noPlace, 'contributor_several_affiliations')
    if (affs.some((a) => a.idType && a.idType !== 'ror'))
      bump(summary.noPlace, 'affiliation_id_not_ror')
    if (c.suffix) bump(summary.noPlace, 'contributor_suffix')
    if (c.orcidAuthenticated) bump(summary.noPlace, 'orcid_authenticated')
    theirs.push({
      given: String(c.givenName ?? ''),
      family: String(c.familyName ?? ''),
      orcid: bareOrcid((c.orcid as string | undefined) ?? null),
      affiliations: affs.map((a) => a.name ?? '').filter(Boolean),
      ror: affs.some((a) => a.idType === 'ror'),
      authenticated: !!c.orcidAuthenticated,
    })
  }

  const p = pair(ours, theirs)
  bump(summary.authors, 'pairs', p.pairs.length)
  bump(summary.authors, 'crossref_unmatched', p.theirs.length)
  bump(summary.authors, 'ours_unmatched', p.ours.length)
  if (ours.length !== theirs.length) bump(summary.authors, 'count_differs_versions')
  let names = 0
  let affs = 0
  let orcids = 0
  const notes: string[] = []
  for (const [a, c] of p.pairs) {
    const n = nameClass(a, c)
    bump(summary.names, n)
    const shownC = `${c.given} ${c.family}`.trim()
    if (n !== 'identical')
      example(`name_${n}`, [
        d.doi,
        v.version,
        a.name,
        `${a.given} | ${a.family}`,
        `${c.given} | ${c.family}`,
      ])
    if (n !== 'identical' && n !== 'case_accents_punctuation') {
      names++
      notes.push(`${a.name} → ${shownC}`)
    }
    const f = affClass(a, c)
    bump(summary.affiliations, f)
    if (f !== 'none' && f !== 'same') {
      affs++
      example(`affiliation_${f}`, [
        d.doi,
        v.version,
        a.name,
        a.affiliation,
        c.affiliations.join(' ; '),
      ])
    }
    const o = orcidClass(a, c)
    bump(summary.orcids, o)
    if (o !== 'none' && o !== 'same') {
      orcids++
      example(`orcid_${o}`, [d.doi, v.version, a.name, a.orcid, c.orcid])
    }
  }
  for (const a of p.ours)
    example('author_ours_unmatched', [d.doi, v.version, a.name, ours.length, theirs.length])
  for (const c of p.theirs)
    example('author_crossref_unmatched', [
      d.doi,
      v.version,
      `${c.given} ${c.family}`,
      ours.length,
      theirs.length,
    ])
  const added = p.ours.length + p.theirs.length
  if (names) bump(summary.changedVersions, 'names')
  if (affs) bump(summary.changedVersions, 'affiliations')
  if (orcids) bump(summary.changedVersions, 'orcids')
  if (added) bump(summary.changedVersions, 'authors_added_or_dropped')
  bump(summary.changedVersions, names || affs || orcids || added ? 'any' : 'none')
  const score = names * 3 + added * 3 + affs + orcids
  if (score) {
    biggest.push({
      version: `${v.preprintId} v${v.version}`,
      doi: d.doi,
      score,
      detail: `${ours.length} ours, ${theirs.length} Crossref; ${notes.slice(0, 3).join('; ')}`,
    })
  }

  // License: Crossref's against PsyArXiv's.
  const lic = d.input.license
  const list = (Array.isArray(lic) ? lic : lic ? [lic] : []) as {
    url?: string
    appliesTo?: string
  }[]
  if (list.length > 1 || list.some((l) => l.appliesTo))
    bump(summary.noPlace, 'license_several_or_applies_to')
  const theirsUrl = list[0]?.url?.replace(/\/$/, '').replace(/^http:/, 'https:') ?? null
  const oursUrl = v.licenseUrl?.replace(/\/$/, '').replace(/^http:/, 'https:') ?? null
  bump(
    summary.license,
    !theirsUrl && !oursUrl
      ? 'both_none'
      : !theirsUrl
        ? 'crossref_none'
        : !oursUrl
          ? 'ours_none'
          : theirsUrl === oursUrl
            ? 'same'
            : 'different',
  )
  if (theirsUrl && oursUrl && theirsUrl !== oursUrl)
    example('license_different', [d.doi, v.version, oursUrl, theirsUrl])
}

// Fields with no place in PsyArXiv's tables, over every record.
const KNOWN = new Set([
  'doi',
  'url',
  'title',
  'abstract',
  'contributors',
  'language',
  'license',
  'relations',
  'postedDate',
  'groupTitle',
  'itemNumber',
  'version',
  'status',
  'postedContentType',
])
const VERSION_LINKS = new Set(['isVersionOf', 'hasVersion', 'isPreprintOf'])
const groupTitles = count<string>()
for (const d of deps) {
  for (const k of Object.keys(d.input)) if (!KNOWN.has(k)) bump(summary.noPlace, `field_${k}`)
  for (const r of (d.input.relations as Json[] | undefined) ?? [])
    if (!VERSION_LINKS.has(String(r.relationshipType)))
      bump(summary.noPlace, `relation_${String(r.relationshipType)}`)
  bump(groupTitles, String(d.input.groupTitle ?? '(none)'))
}

biggest.sort((a, b) => b.score - a.score)
const result = { ...summary, groupTitles, biggest: biggest.slice(0, 10) }
writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 2))
const csv = (rows: string[][]) =>
  rows
    .map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(','))
    .join('\n')
for (const [kind, rows] of examples) writeFileSync(join(out, `${kind}.csv`), csv(rows) + '\n')
console.log(JSON.stringify(result, null, 2))
