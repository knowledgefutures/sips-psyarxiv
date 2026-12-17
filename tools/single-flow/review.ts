/**
 * What the site would send for each OSF-era DOI once imported, against what Crossref holds now
 * (Doily's copy): the review Travis asked for before anything is loaded (planning:
 * sips/psyarxiv/doi-single-flow.md, steps 6 and 7). Run on a local copy the import was applied to.
 *
 *   node --import ./tools/redeposit/register.mjs tools/single-flow/review.ts \
 *     --psyarxiv copy.db --doily doily.db --out <dir>
 *
 * Every field of every record is compared. A change is meaningful unless it is only spacing,
 * the item number or language being added, or the order of links; meaningful changes are listed
 * one per row in <dir>/changes.csv, counted in <dir>/summary.json, and sampled in
 * <dir>/summary.md.
 */
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

import { d1FromSqlite } from '~/test/d1-sqlite'
import { depositInput, loadBaseRecord, loadVersionRecord } from '~/worker/dois/input'

import { isStripped, type Json } from '../redeposit/plan'
import { readDeposits } from './import'
import { fold, nameClass, pair, theirs, type Theirs } from './rules'

const APP = 'https://www.psyarxiv.org'

export interface Change {
  doi: string
  field: string
  kind: string
  before: string
  after: string
}

const space = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
const affs = (c: Json | undefined) =>
  ((c?.affiliations as unknown[] | undefined) ?? []).map((a) =>
    typeof a === 'string'
      ? a.trim()
      : `${String((a as Json).name ?? '').trim()}${(a as Json).id ? ` <${String((a as Json).id)}>` : ''}`,
  )
const person = (c: Json | undefined) =>
  c
    ? [c.givenName, c.familyName].filter(Boolean).join(' ') +
      (c.suffix ? `, ${String(c.suffix)}` : '')
    : ''
const licenses = (l: unknown) =>
  (Array.isArray(l) ? l : l ? [l] : []).map((x) =>
    String((x as Json).url ?? '')
      .replace(/\/$/, '')
      .replace(/^http:/, 'https:'),
  )

/** The meaningful differences between Crossref's record and the one the site would send. */
export function compare(
  doi: string,
  before: Json,
  after: Json,
): { changes: Change[]; trivial: string[] } {
  const changes: Change[] = []
  const trivial: string[] = []
  const add = (field: string, kind: string, b: unknown, a: unknown) =>
    changes.push({ doi, field, kind, before: String(b ?? ''), after: String(a ?? '') })

  if (before.url !== after.url) add('url', 'changed', before.url, after.url)
  if (space(before.title) !== space(after.title)) {
    const withdrawn =
      String(after.title ?? '').startsWith('Withdrawn: ') &&
      !String(before.title ?? '').startsWith('Withdrawn: ')
    add('title', withdrawn ? 'withdrawn_prefix' : 'changed', before.title, after.title)
  } else if (before.title !== after.title) trivial.push('title_spacing')
  const squeeze = (s: unknown) => String(s ?? '').replace(/\s+/g, '')
  if (squeeze(before.abstract) !== squeeze(after.abstract)) {
    add(
      'abstract',
      !before.abstract ? 'added' : !after.abstract ? 'removed' : 'changed',
      before.abstract,
      after.abstract,
    )
  } else if (before.abstract !== after.abstract) trivial.push('abstract_spacing')
  if (before.postedDate !== after.postedDate)
    add('postedDate', 'changed', before.postedDate, after.postedDate)
  const bl = licenses(before.license).join(' ')
  const al = licenses(after.license).join(' ')
  if (bl !== al) add('license', !bl ? 'added' : !al ? 'removed' : 'changed', bl, al)
  else if (JSON.stringify(before.license) !== JSON.stringify(after.license))
    trivial.push('license_start_date')
  if (JSON.stringify(before.status ?? null) !== JSON.stringify(after.status ?? null))
    add(
      'status',
      before.status ? (after.status ? 'changed' : 'removed') : 'withdrawn_added',
      JSON.stringify(before.status ?? ''),
      JSON.stringify(after.status ?? ''),
    )
  if (String(before.version ?? '') !== String(after.version ?? ''))
    add('version', 'changed', before.version, after.version)
  if (before.itemNumber !== after.itemNumber) {
    if (!before.itemNumber) trivial.push('item_number_added')
    else if (`osf.io/${String(before.itemNumber)}` === after.itemNumber)
      trivial.push('item_number_osf_prefix')
    else add('itemNumber', 'changed', before.itemNumber, after.itemNumber)
  }
  if (before.language !== after.language) {
    if (!before.language) trivial.push('language_added')
    else add('language', 'changed', before.language, after.language)
  }
  const rel = (r: unknown) =>
    new Set(
      ((r as Json[] | undefined) ?? []).map(
        (x) => `${String(x.relationshipType)} ${String(x.identifier).toLowerCase()}`,
      ),
    )
  const br = rel(before.relations)
  const ar = rel(after.relations)
  for (const x of br) if (!ar.has(x)) add('relations', 'removed', x, '')
  for (const x of ar) if (!br.has(x)) add('relations', 'added', '', x)

  // Every other field the record has, so nothing changes unseen.
  const handled = new Set([
    'doi',
    'url',
    'title',
    'abstract',
    'postedDate',
    'license',
    'status',
    'version',
    'itemNumber',
    'language',
    'relations',
    'contributors',
  ])
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (handled.has(k)) continue
    // Doily's default: a record without it is a preprint.
    if (k === 'postedContentType' && (before[k] ?? 'preprint') === (after[k] ?? 'preprint'))
      continue
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
      add(
        k,
        before[k] === undefined ? 'added' : after[k] === undefined ? 'removed' : 'changed',
        JSON.stringify(before[k] ?? ''),
        JSON.stringify(after[k] ?? ''),
      )
  }

  // Authors, paired by name as the import pairs them, so a reordering is not read as changes.
  const raw = (x: Json) =>
    ((x.contributors as Json[] | undefined) ?? []).filter((c) => c.kind === 'person')
  const bp = raw(before)
  const ap = raw(after)
  const bo = ((before.contributors as Json[] | undefined) ?? []).length - bp.length
  if (bo) add('contributors', 'organization_dropped', bo, 0)
  const tb = bp.map((c) => ({ ...theirs({ contributors: [c] }).people[0]!, raw: c }))
  const ta = ap.map((c) => ({ ...theirs({ contributors: [c] }).people[0]!, raw: c }))
  const p = pair(tb, ta)
  for (const b of p.ours) add('author', 'removed', person(b.raw), '')
  for (const a of p.theirs) add('author', 'added', '', person(a.raw))
  const order = (list: (Theirs & { raw: Json })[]) =>
    list.map((x) => fold(`${x.given} ${x.family}`))
  const kept = new Set(p.pairs.map(([b]) => b))
  const keptAfter = new Set(p.pairs.map(([, a]) => a))
  const byBefore = new Map(p.pairs.map(([b, a]) => [b, a]))
  if (
    order(tb.filter((b) => kept.has(b)).map((b) => byBefore.get(b)!)).join('|') !==
    order(ta.filter((a) => keptAfter.has(a))).join('|')
  )
    add(
      'authors',
      'order_changed',
      tb.map((x) => person(x.raw)).join('; '),
      ta.map((x) => person(x.raw)).join('; '),
    )
  for (const [b, a] of p.pairs) {
    const cls = nameClass(
      { given: b.given, family: b.family },
      { given: a.given, family: a.family },
    )
    if (cls !== 'identical') {
      // Trivial only when each part is the same, case and accents aside; a name split another
      // way, or in another order, changes what Crossref holds as the family name.
      const sameParts = fold(b.given) === fold(a.given) && fold(b.family) === fold(a.family)
      if (cls === 'case_accents_punctuation' && sameParts) trivial.push('name_case')
      else
        add(
          'author_name',
          cls === 'case_accents_punctuation' ? 'split_or_order' : cls,
          person(b.raw),
          person(a.raw),
        )
    }
    if ((b.suffix ?? '') !== (a.suffix ?? ''))
      add(
        'author_suffix',
        b.suffix ? (a.suffix ? 'changed' : 'removed') : 'added',
        `${person(b.raw)}: ${b.suffix ?? ''}`,
        a.suffix,
      )
    const ba = affs(b.raw).join(' ; ')
    const aa = affs(a.raw).join(' ; ')
    if (ba !== aa) {
      const plain = (s: string) => fold(s.replace(/ <[^>]+>/g, ''))
      const kind = !ba
        ? 'added'
        : !aa
          ? 'removed'
          : plain(ba) === plain(aa)
            ? 'ror_or_spelling'
            : 'changed'
      add('author_affiliation', kind, `${person(b.raw)}: ${ba}`, aa)
    }
    const bo2 = b.orcid ?? ''
    const ao = a.orcid ?? ''
    if (bo2 !== ao)
      add(
        'author_orcid',
        !bo2 ? 'added' : !ao ? 'removed' : 'changed',
        `${person(b.raw)}: ${bo2}`,
        ao,
      )
    else if (bo2 && b.authenticated !== a.authenticated)
      add(
        'author_orcid',
        a.authenticated ? 'authenticated_added' : 'authenticated_removed',
        `${person(b.raw)}: ${bo2}`,
        ao,
      )
  }
  return { changes, trivial }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { psyarxiv: { type: 'string' }, doily: { type: 'string' }, out: { type: 'string' } },
  })
  if (!values.psyarxiv || !values.doily || !values.out) {
    console.error('usage: review.ts --psyarxiv copy.db --doily doily.db --out <dir>')
    process.exit(1)
  }
  mkdirSync(values.out, { recursive: true })
  const sqlite = new DatabaseSync(values.psyarxiv, { readOnly: true })
  const db = d1FromSqlite(sqlite)
  const byDeposit = new Map(
    readDeposits(new DatabaseSync(values.doily, { readOnly: true })).map((d) => [d.id, d]),
  )
  const rows = sqlite
    .prepare(
      `SELECT d.version_id, d.preprint_id, d.kind, d.doi, d.deposit_id, d.hold,
         p.state = 'withdrawn' OR v.state = 'withdrawn' AS withdrawn
       FROM version_dois d JOIN preprints p ON p.id = d.preprint_id
       LEFT JOIN preprint_versions v ON v.id = d.version_id
       WHERE d.mode = 'live' AND p.source = 'osf' AND p.purged_at IS NULL ORDER BY d.doi`,
    )
    .all() as {
    version_id: string
    preprint_id: string
    kind: string
    doi: string
    deposit_id: string
    hold: string | null
    withdrawn: number
  }[]

  const counts: Record<string, number> = {}
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1)
  const records = {
    compared: 0,
    unchanged: 0,
    changed: 0,
    held: 0,
    not_in_doily: 0,
    not_built: 0,
    withdrawn_changed: 0,
  }
  const recordsWith: Record<string, number> = {}
  const samples = new Map<string, Change[]>()
  const csv = createWriteStream(join(values.out, 'changes.csv'))
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  csv.write('doi,record,field,kind,before,after\n')
  for (const r of rows) {
    const d = byDeposit.get(r.deposit_id)
    if (!d) {
      records.not_in_doily++
      continue
    }
    if (r.hold) {
      records.held++
      continue
    }
    const record =
      r.kind === 'base'
        ? await loadBaseRecord(db, r.preprint_id, 'live', r.doi)
        : await loadVersionRecord(db, r.version_id, 'live')
    if (!record) {
      records.not_built++
      continue
    }
    const after = { ...depositInput(record, APP), doi: r.doi } as unknown as Json
    const { changes, trivial } = compare(r.doi, d.input, after)
    // Which kind of record, for reading the changes: a withdrawn one (sent in the bulk withdrawal
    // update), one COS emptied, a base (now carrying its latest version), or a version.
    const category = r.withdrawn ? 'withdrawn' : isStripped(d.input) ? 'emptied_by_cos' : r.kind
    records.compared++
    bump(`category_${category}`)
    for (const t of trivial) bump(`trivial_${t}`)
    if (!changes.length) {
      records.unchanged++
      continue
    }
    records.changed++
    if (r.withdrawn) records.withdrawn_changed++
    bump(`changed_${category}`)
    const kinds = new Set<string>()
    for (const c of changes) {
      const k = `${category} ${c.field}:${c.kind}`
      bump(k)
      kinds.add(k)
      const list = samples.get(k) ?? []
      if (list.length < 8) list.push(c)
      samples.set(k, list)
      csv.write(
        [c.doi, category, c.field, c.kind, c.before.slice(0, 500), c.after.slice(0, 500)]
          .map(cell)
          .join(',') + '\n',
      )
    }
    for (const k of kinds) recordsWith[k] = (recordsWith[k] ?? 0) + 1
  }
  csv.end()
  const summary = { records, changesByKind: counts, recordsByKind: recordsWith }
  writeFileSync(join(values.out, 'summary.json'), JSON.stringify(summary, null, 2))
  const md = [
    '# What the import would change at Crossref',
    '',
    `Records compared: ${records.compared}; unchanged ${records.unchanged}; changed ${records.changed} (withdrawn ${records.withdrawn_changed}); held ${records.held}.`,
    '',
    '| Change | Records | Changes |',
    '|---|---|---|',
    ...Object.entries(recordsWith)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `| ${k} | ${n} | ${counts[k]} |`),
    '',
    ...[...samples].flatMap(([k, list]) => [
      `## ${k}`,
      '',
      ...list.map((c) => `- ${c.doi}: ${c.before.slice(0, 160)} → ${c.after.slice(0, 160)}`),
      '',
    ]),
  ]
  writeFileSync(join(values.out, 'summary.md'), md.join('\n'))
  console.log(JSON.stringify(summary, null, 2))
}
