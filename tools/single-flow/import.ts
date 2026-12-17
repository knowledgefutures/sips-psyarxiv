/**
 * The OSF-era DOIs into the site's own DOI flow (planning: sips/psyarxiv/doi-single-flow.md,
 * step 5). From local copies of PsyArXiv's and Doily's databases it works out
 *
 *  - a `version_dois` row for every OSF-era DOI Crossref has (registered, live, not stale), so
 *    the site sends it from then on like any other, held where it must not be sent yet; and
 *  - each OSF-era author entry as Crossref has it, by the rules in rules.ts,
 *
 * and writes them as SQL statements, one per line, never touching a database it was not asked
 * to. With `--apply` it runs them on a local copy (the rehearsal), never on a deployed database.
 *
 *   node --import ./tools/redeposit/register.mjs tools/single-flow/import.ts \
 *     --psyarxiv px.db --doily doily.db --out <dir> [--apply copy.db]
 *
 * Writes <dir>/version_dois.sql, <dir>/version_authors.sql, <dir>/summary.json and
 * <dir>/unmatched.csv (authors the rules could not pair, for Travis to settle by hand).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

import { isStripped, roleOf, type Json } from '../redeposit/plan'
import { changed, merge, ours, pair, theirs, unguessed, type Entry, type Ours } from './rules'

const OSF_DOI = /^10\.\d{4,9}\/osf\.io\/([a-z0-9]+)(?:_v(\d+))?$/
const HOLDS = new URL('../redeposit/holds/', import.meta.url)

export interface Deposit {
  id: string
  doi: string
  url: string
  input: Json
  unmapped: string[]
}

export interface DoiRow {
  versionId: string
  preprintId: string
  version: number
  kind: 'base' | 'version'
  doi: string
  depositId: string
  hold: 'crossref_move' | 'lossy' | 'withdrawn' | 'journal_doi' | null
}

export interface EntryUpdate {
  versionId: string
  position: number
  before: Ours
  entry: Entry
  nameKept: ReturnType<typeof merge>['nameKept']
}

/** A version with no license whose Crossref record has one (the redeposit's rule: Crossref's stands). */
export interface LicenseFill {
  versionId: string
  licenseId: string
}

export interface ImportPlan {
  rows: DoiRow[]
  updates: EntryUpdate[]
  licenses: LicenseFill[]
  unmatched: { doi: string; versionId: string; side: 'ours' | 'crossref'; name: string }[]
  /** Each version's preprint, for the history events. */
  preprintOfVersion: Map<string, string>
  /** Versions or bases with another DOI on its way: the import's DOI not added, for a look. */
  conflicts: { versionId: string; doi: string }[]
  /** Entries taking a Crossref name with another family name: name changes, mostly; for a look. */
  otherFamily: { doi: string; versionId: string; ours: string; crossref: string }[]
  counts: Record<string, number>
}

function listFile(file: URL): Set<string> {
  return new Set(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((l) =>
        l
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\/(dx\.)?doi\.org\//, ''),
      )
      .filter((l) => l && !l.startsWith('#')),
  )
}

/** The plan, from a PsyArXiv database and Doily's live deposits under the prefix. */
export function planImport(
  px: DatabaseSync,
  deposits: Deposit[],
  /** `journal`: preprints whose journal DOI doi.org doesn't know (journals.ts), held until fixed. */
  holds: { crossrefMove: Set<string>; neverSend: Set<string>; journal?: Set<string> },
  prefix = '10.31234',
): ImportPlan {
  const counts: Record<string, number> = {}
  const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n)

  const preprints = new Map(
    (
      px
        .prepare(
          `SELECT id, purged_at IS NOT NULL AS purged, state = 'withdrawn' AS withdrawn
           FROM preprints WHERE source = 'osf'`,
        )
        .all() as {
        id: string
        purged: number
        withdrawn: number
      }[]
    ).map((p) => [p.id.toLowerCase(), p]),
  )
  const versionId = px.prepare(
    `SELECT id, state = 'withdrawn' AS withdrawn FROM preprint_versions
     WHERE preprint_id = ? AND version = ?`,
  )
  const latest = px.prepare(`SELECT max(version) AS n FROM preprint_versions WHERE preprint_id = ?`)
  // A DOI or deposit some row already holds is in the site's flow already. A row for the same
  // version or base that is still empty (asked for, never created) takes the import's DOI.
  const taken = px.prepare(
    `SELECT 1 FROM version_dois WHERE lower(doi) = ? OR deposit_id = ? LIMIT 1`,
  )
  const rowOf = px.prepare(
    `SELECT doi IS NULL AND deposit_id IS NULL AND mint_request IS NULL AS empty
     FROM version_dois WHERE version_id = ?`,
  )

  // Each DOI's role, the exact name first: `osf.io/<id>` for a base, `osf.io/<id>_v<n>` for v<n>.
  const roles = new Map<string, { base?: Deposit; versions: Map<number, Deposit> }>()
  for (const d of deposits) {
    const m = OSF_DOI.exec(d.doi)
    if (!m || !d.doi.startsWith(`${prefix}/`)) {
      bump('skipped_not_osf_era')
      continue
    }
    if (holds.neverSend.has(d.doi)) {
      bump('skipped_never_send')
      continue
    }
    const id = m[1]!.toLowerCase()
    const role = roleOf(d.url, id)
    if (!role || (m[2] && (role.kind !== 'version' || role.version !== Number(m[2])))) {
      bump('skipped_url_not_its_role')
      continue
    }
    const e = roles.get(id) ?? { versions: new Map() }
    if (role.kind === 'base') {
      if (e.base) bump('skipped_second_base')
      if (!e.base || d.doi === `${prefix}/osf.io/${id}`) e.base = d
    } else {
      if (e.versions.has(role.version)) bump('skipped_second_version_doi')
      if (!e.versions.has(role.version) || d.doi === `${prefix}/osf.io/${id}_v${role.version}`)
        e.versions.set(role.version, d)
    }
    roles.set(id, e)
  }

  const rows: DoiRow[] = []
  const conflicts: { versionId: string; doi: string }[] = []
  const preprintOfVersion = new Map<string, string>()
  const updates: EntryUpdate[] = []
  const licenses: LicenseFill[] = []
  const unmatched: ImportPlan['unmatched'] = []
  const norm = (u: string) =>
    u
      .trim()
      .replace(/\/$/, '')
      .replace(/^http:/, 'https:')
      .replace(/\/legalcode$/, '')
  const noLicense = new Set(
    (px.prepare(`SELECT id FROM licenses WHERE url IS NULL`).all() as { id: string }[]).map(
      (l) => l.id,
    ),
  )
  const licenseByUrl = new Map(
    (
      px.prepare(`SELECT id, url FROM licenses WHERE url IS NOT NULL`).all() as {
        id: string
        url: string
      }[]
    ).map((l) => [norm(l.url), l.id]),
  )
  const authorsOf = px.prepare(
    `SELECT a.position, a.name, a.given_name, a.family_name, a.orcid, a.affiliation,
       a.affiliation_ror, a.suffix, a.orcid_authenticated, a.more_affiliations,
       EXISTS (SELECT 1 FROM people pe LEFT JOIN users u ON u.id = pe.user_id
               WHERE pe.id = a.person_id
                 AND ((pe.orcid_verified = 1 AND pe.orcid = a.orcid)
                   OR (u.orcid_verified = 1 AND u.orcid = a.orcid))) AS orcid_verified
     FROM version_authors a WHERE a.version_id = ? ORDER BY a.position`,
  )
  const otherFamily: ImportPlan['otherFamily'] = []
  const write = (
    versionId: string,
    a: Ours,
    entry: Entry,
    nameKept: EntryUpdate['nameKept'] = null,
  ) => {
    if (entry.affiliation === null && a.affiliation !== null) bump('affiliations_removed')
    if (entry.affiliation !== null && entry.affiliation !== a.affiliation)
      bump('affiliations_from_crossref')
    if (entry.orcid === null && a.orcid !== null) bump('orcids_removed_unverified')
    if (entry.orcid !== null && entry.orcid !== a.orcid) bump('orcids_from_crossref')
    if (
      entry.name !== a.name ||
      entry.givenName !== a.givenName ||
      entry.familyName !== a.familyName
    )
      bump('names_changed')
    if (!changed(a, entry)) return
    updates.push({ versionId, position: a.position, before: a, entry, nameKept })
  }

  for (const [id, e] of roles) {
    const p = preprints.get(id)
    if (!p) {
      bump('skipped_no_page', (e.base ? 1 : 0) + e.versions.size)
      continue
    }
    const add = (
      d: Deposit,
      kind: 'base' | 'version',
      version: number,
      vid: string,
      withdrawn: boolean,
    ) => {
      if (taken.get(d.doi, d.id)) {
        bump('skipped_already_in_flow')
        return
      }
      const existing = rowOf.get(vid) as { empty: number } | undefined
      if (existing && !existing.empty) {
        // Another DOI is on its way for this version or base: left for staff, listed.
        bump('skipped_row_with_other_doi')
        conflicts.push({ versionId: vid, doi: d.doi })
        return
      }
      if (existing) bump('rows_filling_empty')
      rows.push({
        versionId: vid,
        preprintId: id,
        version,
        kind,
        doi: d.doi,
        depositId: d.id,
        // Withdrawn records go out together in the bulk withdrawal update (Travis, 2026-12-17),
        // which clears this hold; until then nothing sends them, a sign-in's ORCID included.
        hold: holds.crossrefMove.has(d.doi)
          ? 'crossref_move'
          : d.unmapped.length
            ? 'lossy'
            : withdrawn
              ? 'withdrawn'
              : holds.journal?.has(id)
                ? 'journal_doi'
                : null,
      })
    }
    if (e.base) add(e.base, 'base', 0, `base:${id}`, !!p.withdrawn || !!p.purged)
    for (const [version, d] of e.versions) {
      const v = versionId.get(id, version) as { id: string; withdrawn: number } | undefined
      if (!v) {
        bump('skipped_no_version_page')
        continue
      }
      add(d, 'version', version, v.id, !!p.withdrawn || !!p.purged || !!v.withdrawn)
    }
  }

  // Author entries, for every OSF-era version that is not purged: frozen as Crossref has them,
  // from the record that describes the version (its own DOI's, or for the latest, the base's).
  for (const [id, p] of preprints) {
    if (p.purged) continue
    const e = roles.get(id)
    const n = (latest.get(id) as { n: number | null }).n
    const versions = px
      // Only versions imported from OSF: one accepted here keeps what its author gave.
      .prepare(
        `SELECT id, version, license_id FROM preprint_versions
         WHERE preprint_id = ? AND submission_id IS NULL`,
      )
      .all(id) as { id: string; version: number; license_id: string | null }[]
    for (const v of versions) {
      preprintOfVersion.set(v.id, id)
      const mine = (authorsOf.all(v.id) as Record<string, unknown>[]).map(ours)
      if (!mine.length) {
        bump('versions_without_own_authors')
        continue
      }
      const d = e?.versions.get(v.version) ?? (v.version === n ? e?.base : undefined)
      const unusable = !d
        ? 'versions_without_crossref_record'
        : d.unmapped.length
          ? 'versions_lossy_record'
          : isStripped(d.input)
            ? 'versions_stripped_record'
            : null
      if (unusable || !d) {
        bump(unusable ?? 'versions_without_crossref_record')
        for (const a of mine) write(v.id, a, unguessed(a))
        continue
      }
      // "No license" (a row with no URL) or none: Crossref's, as published (Travis, 2026-12-17).
      if (!v.license_id || noLicense.has(v.license_id)) {
        const lic = d.input.license
        const url = ((Array.isArray(lic) ? lic[0] : lic) as Json | undefined)?.url
        const licenseId = typeof url === 'string' ? licenseByUrl.get(norm(url)) : undefined
        if (licenseId) licenses.push({ versionId: v.id, licenseId })
        else if (url) bump('license_unknown_url')
      }
      const t = theirs(d.input)
      const p2 = pair(mine, t.people)
      bump('versions_compared')
      for (const a of p2.ours) {
        unmatched.push({ doi: d.doi, versionId: v.id, side: 'ours', name: a.name })
        write(v.id, a, unguessed(a))
      }
      for (const c of p2.theirs)
        unmatched.push({
          doi: d.doi,
          versionId: v.id,
          side: 'crossref',
          name: `${c.given} ${c.family}`.trim(),
        })
      for (const [a, c] of p2.pairs) {
        const m = merge(a, c)
        if (m.nameKept) bump(`name_kept_${m.nameKept}`)
        if (m.otherFamily) {
          bump('names_other_family')
          otherFamily.push({ doi: d.doi, versionId: v.id, ours: a.name, crossref: m.entry.name })
        }
        write(v.id, a, m.entry, m.nameKept)
      }
    }
  }
  bump('rows', rows.length)
  bump('rows_held_crossref_move', rows.filter((r) => r.hold === 'crossref_move').length)
  bump('rows_held_lossy', rows.filter((r) => r.hold === 'lossy').length)
  bump('rows_held_withdrawn', rows.filter((r) => r.hold === 'withdrawn').length)
  bump('rows_held_journal_doi', rows.filter((r) => r.hold === 'journal_doi').length)
  bump('entries_changed', updates.length)
  bump('licenses_filled', licenses.length)
  bump('authors_unmatched', unmatched.length)
  return { rows, updates, licenses, unmatched, otherFamily, conflicts, preprintOfVersion, counts }
}

const q = (v: string | number | boolean | null) =>
  v === null
    ? 'NULL'
    : typeof v === 'number'
      ? String(v)
      : typeof v === 'boolean'
        ? v
          ? '1'
          : '0'
        : `'${v.replace(/'/g, "''")}'`

/** One statement per line. Each is conditional, so a second run changes nothing. */
export function statements(plan: ImportPlan): {
  dois: string[]
  authors: string[]
  licenses: string[]
  events: string[]
} {
  const dois = plan.rows.map(
    (r) =>
      // A new row, or an empty one (asked for, never created) taking the DOI. A clash on another
      // DOI or deposit fails the statement, loudly.
      `INSERT INTO version_dois (version_id, preprint_id, version, kind, doi, deposit_id, status, stale, mode, deposit_status, hold, registered_at, created_at, updated_at) ` +
      `VALUES (${q(r.versionId)}, ${q(r.preprintId)}, ${r.version}, ${q(r.kind)}, ${q(r.doi)}, ${q(r.depositId)}, 'registered', 0, 'live', 'registered', ${q(r.hold)}, datetime('now'), datetime('now'), datetime('now')) ` +
      `ON CONFLICT(version_id) DO UPDATE SET doi = excluded.doi, deposit_id = excluded.deposit_id, status = 'registered', stale = 0, mode = 'live', deposit_status = 'registered', hold = excluded.hold, registered_at = excluded.registered_at, updated_at = excluded.updated_at ` +
      `WHERE version_dois.doi IS NULL AND version_dois.deposit_id IS NULL AND version_dois.mint_request IS NULL;`,
  )
  // Written only while the entry is still as read, so a change made since is never overwritten.
  const authors = plan.updates.map(
    ({ versionId, position, before: b, entry: e }) =>
      `UPDATE version_authors SET name = ${q(e.name)}, given_name = ${q(e.givenName)}, family_name = ${q(e.familyName)}, suffix = ${q(e.suffix)}, orcid = ${q(e.orcid)}, orcid_authenticated = ${q(e.orcidAuthenticated)}, affiliation = ${q(e.affiliation)}, affiliation_ror = ${q(e.affiliationRor)}, more_affiliations = ${q(e.moreAffiliations)} ` +
      `WHERE version_id = ${q(versionId)} AND position = ${position} AND name IS ${q(b.name)} AND given_name IS ${q(b.givenName)} AND family_name IS ${q(b.familyName)} AND suffix IS ${q(b.suffix)} AND orcid IS ${q(b.orcidStored)} AND orcid_authenticated = ${q(b.orcidAuthenticated)} AND affiliation IS ${q(b.affiliationStored)} AND affiliation_ror IS ${q(b.affiliationRor)} AND more_affiliations IS ${q(b.moreAffiliations)};`,
  )
  // Only where the version has none.
  const licenses = plan.licenses.map(
    (l) =>
      `UPDATE preprint_versions SET license_id = ${q(l.licenseId)} WHERE id = ${q(l.versionId)} AND (license_id IS NULL OR license_id IN (SELECT id FROM licenses WHERE url IS NULL));`,
  )
  // One event per preprint whose versions changed, for its history (staff timeline).
  const perPreprint = new Map<string, { entries: number; licenses: number }>()
  const preprintOf = (versionId: string) => plan.preprintOfVersion.get(versionId)
  for (const u of plan.updates) {
    const id = preprintOf(u.versionId)
    if (!id) continue
    const e = perPreprint.get(id) ?? { entries: 0, licenses: 0 }
    e.entries++
    perPreprint.set(id, e)
  }
  for (const l of plan.licenses) {
    const id = preprintOf(l.versionId)
    if (!id) continue
    const e = perPreprint.get(id) ?? { entries: 0, licenses: 0 }
    e.licenses++
    perPreprint.set(id, e)
  }
  const events = [...perPreprint].map(
    ([id, n]) =>
      `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data) SELECT lower(hex(randomblob(16))), 'preprint', ${q(id)}, NULL, 'authors_as_published', ${q(JSON.stringify({ entries: n.entries, licenses: n.licenses }))} WHERE NOT EXISTS (SELECT 1 FROM events WHERE entity_type = 'preprint' AND entity_id = ${q(id)} AND kind = 'authors_as_published');`,
  )
  return { dois, authors, licenses, events }
}

export function readDeposits(doily: DatabaseSync, prefix = '10.31234'): Deposit[] {
  return (
    doily
      .prepare(
        `SELECT id, lower(doi) AS doi, url, input, unmapped FROM deposit
         WHERE mode = 'live' AND lower(doi) LIKE ?
           AND (status = 'registered' OR imported_at IS NOT NULL OR first_registered_at IS NOT NULL)`,
      )
      .all(`${prefix}/osf.io/%`) as {
      id: string
      doi: string
      url: string
      input: string
      unmapped: string | null
    }[]
  ).map((r) => ({
    id: r.id,
    doi: r.doi,
    url: r.url,
    input: JSON.parse(r.input) as Json,
    unmapped: r.unmapped ? (JSON.parse(r.unmapped) as string[]) : [],
  }))
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      psyarxiv: { type: 'string' },
      doily: { type: 'string' },
      out: { type: 'string' },
      apply: { type: 'string' },
      'journal-unfixed': { type: 'string' },
    },
  })
  if (!values.psyarxiv || !values.doily || !values.out) {
    console.error(
      'usage: import.ts --psyarxiv px.db --doily doily.db --out <dir> [--apply copy.db]',
    )
    process.exit(1)
  }
  mkdirSync(values.out, { recursive: true })
  const px = new DatabaseSync(values.psyarxiv, { readOnly: true })
  const plan = planImport(px, readDeposits(new DatabaseSync(values.doily, { readOnly: true })), {
    crossrefMove: listFile(new URL('crossref-move.txt', HOLDS)),
    neverSend: listFile(new URL('never-send.txt', HOLDS)),
    journal: values['journal-unfixed']
      ? new Set(
          readFileSync(values['journal-unfixed'], 'utf8')
            .split('\n')
            .slice(1)
            .map((l) => l.split(',')[0]!.replace(/"/g, '').toLowerCase())
            .filter(Boolean),
        )
      : undefined,
  })
  const { dois, authors, licenses, events } = statements(plan)
  writeFileSync(join(values.out, 'events.sql'), events.join('\n') + '\n')
  writeFileSync(
    join(values.out, 'conflicts.csv'),
    ['version_id,doi', ...plan.conflicts.map((c) => `${c.versionId},${c.doi}`)].join('\n') + '\n',
  )
  writeFileSync(join(values.out, 'version_dois.sql'), dois.join('\n') + '\n')
  writeFileSync(join(values.out, 'version_authors.sql'), authors.join('\n') + '\n')
  writeFileSync(join(values.out, 'version_licenses.sql'), licenses.join('\n') + '\n')
  writeFileSync(join(values.out, 'summary.json'), JSON.stringify(plan.counts, null, 2))
  writeFileSync(
    join(values.out, 'unmatched.csv'),
    [
      'doi,version_id,side,name',
      ...plan.unmatched.map((u) =>
        [u.doi, u.versionId, u.side, `"${u.name.replace(/"/g, '""')}"`].join(','),
      ),
    ].join('\n') + '\n',
  )
  writeFileSync(
    join(values.out, 'other-family.csv'),
    [
      'doi,version_id,psyarxiv_now,crossref',
      ...plan.otherFamily.map((o) =>
        [o.doi, o.versionId, o.ours, o.crossref].map((v) => `"${v.replace(/"/g, '""')}"`).join(','),
      ),
    ].join('\n') + '\n',
  )
  if (values.apply) {
    const copy = new DatabaseSync(values.apply)
    copy.exec('BEGIN')
    for (const s of [...dois, ...authors, ...licenses, ...events]) copy.exec(s)
    copy.exec('COMMIT')
    console.error(
      `applied ${dois.length + authors.length + licenses.length + events.length} statements to ${values.apply}`,
    )
  }
  console.log(JSON.stringify(plan.counts, null, 2))
}
