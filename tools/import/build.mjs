#!/usr/bin/env node
/**
 * Build the catalog import: OSF snapshot → SQL files for D1.
 *
 *   node tools/import/build.mjs <snapshot-dir>
 *
 * Reads a catalog snapshot in the early demo's format (`public/data/`: licenses,
 * subjects, and `records/*.json` — one record per preprint, its latest version) and writes
 * `data/import/NNN.sql`, each under D1's per-file comfort size and every statement under its
 * 100 KB limit. `load.mjs` applies them.
 *
 * Idempotent: the first file deletes every imported (`source = 'osf'`) row and its joins, so a
 * re-run replaces the import without touching anything submitted here.
 *
 * What the snapshot does not have yet, and the full OSF scrape will:
 * earlier versions (only the latest of each preprint is here, so `first_posted_at` is the
 * latest version's date for the ~260 preprints past v1), submitter account age, and the 26
 * records OSF lists as public but still `pending`, which are skipped.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const src = process.argv[2] ?? process.env.IMPORT_SRC
if (!src) {
  console.error('Usage: node tools/import/build.mjs <snapshot dir>  (or IMPORT_SRC=<dir>)')
  process.exit(1)
}
const SRC = resolve(src)
const OUT = resolve(import.meta.dirname, '../../data/import')

const STATEMENT_BYTES = 90_000
const FILE_BYTES = 20_000_000

const q = (v) => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  return `'${String(v).replace(/'/g, "''")}'`
}
const json = (v) => q(JSON.stringify(v ?? []))

/** `2024-08-23T17:00:34.931219` → `2024-08-23 17:00:34`. */
const ts = (v) => (v ? String(v).slice(0, 19).replace('T', ' ') : null)

const assertion = (v) => (['available', 'no', 'not_applicable'].includes(v) ? v : null)

/**
 * OSF's DOI pattern: `10.31234/osf.io/<guid>`, with a `_v<n>` suffix for versions posted after
 * versioned DOIs arrived (late January 2025).
 */
function versionDoi(id, version, postedAt) {
  const versioned = postedAt && postedAt >= '2025-01-27'
  return `10.31234/osf.io/${id}${versioned ? `_v${version}` : ''}`
}

// --- Read ---------------------------------------------------------------

const licenses = JSON.parse(readFileSync(join(SRC, 'licenses.json'), 'utf8'))
const subjects = JSON.parse(readFileSync(join(SRC, 'subjects.json'), 'utf8'))
const records = []
for (const f of readdirSync(join(SRC, 'records')).sort()) {
  records.push(...Object.values(JSON.parse(readFileSync(join(SRC, 'records', f), 'utf8'))))
}
const kept = records
  .filter((r) => r.reviewsState === 'accepted' || r.reviewsState === 'withdrawn')
  .sort(
    (a, b) =>
      (a.datePublished ?? '').localeCompare(b.datePublished ?? '') || a.id.localeCompare(b.id),
  )

const subjectName = new Map(subjects.map((s) => [s.id, s.name]))

// --- Emit ---------------------------------------------------------------

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

let fileNo = 0
let buf = []
let bufBytes = 0
function flushFile() {
  if (!buf.length) return
  writeFileSync(join(OUT, `${String(fileNo).padStart(3, '0')}.sql`), buf.join('\n') + '\n')
  fileNo++
  buf = []
  bufBytes = 0
}
function stmt(s) {
  buf.push(s)
  bufBytes += s.length
  if (bufBytes > FILE_BYTES) flushFile()
}

/** Multi-row INSERT, split so no single statement passes STATEMENT_BYTES. */
function insertRows(head, rows) {
  let batch = []
  let size = head.length
  for (const r of rows) {
    if (batch.length && size + r.length > STATEMENT_BYTES) {
      stmt(`${head} VALUES\n${batch.join(',\n')};`)
      batch = []
      size = head.length
    }
    batch.push(r)
    size += r.length + 2
  }
  if (batch.length) stmt(`${head} VALUES\n${batch.join(',\n')};`)
}

// Replace the previous import, leaving native rows alone.
stmt(`DELETE FROM preprints_fts WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'osf');`)
stmt(
  `DELETE FROM preprint_authors WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(
  `DELETE FROM preprint_subjects WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(
  `DELETE FROM version_authors WHERE version_id IN (SELECT id FROM preprint_versions WHERE osf_id IS NOT NULL OR preprint_id IN (SELECT id FROM preprints WHERE source = 'osf'));`,
)
stmt(
  `DELETE FROM version_subjects WHERE version_id IN (SELECT id FROM preprint_versions WHERE osf_id IS NOT NULL OR preprint_id IN (SELECT id FROM preprints WHERE source = 'osf'));`,
)
stmt(
  `DELETE FROM preprint_versions WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(`DELETE FROM preprints WHERE source = 'osf';`)
stmt(`DELETE FROM people WHERE id LIKE 'osf:%' OR id LIKE 'name:%';`)

const SHORT = {
  'No license': 'No license',
  'CC-By Attribution 4.0 International': 'CC BY 4.0',
  'CC0 1.0 Universal': 'CC0 1.0',
}
insertRows(
  'INSERT OR REPLACE INTO licenses (id, name, short_name, url, selectable)',
  licenses.map(
    (l) =>
      `(${q(l.id)}, ${q(l.name)}, ${q(SHORT[l.name] ?? l.name)}, ${q(l.url || null)}, ${l.name === 'No license' ? 0 : 1})`,
  ),
)

// Siblings ordered by name; the admin can reorder.
insertRows(
  'INSERT OR REPLACE INTO subjects (id, name, parent_id, depth, position, active)',
  [...subjects]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s, i) => `(${q(s.id)}, ${q(s.name)}, ${q(s.parentId)}, ${s.depth}, ${i}, 1)`),
)

const people = new Map()
const preprintRows = []
const versionRows = []
const authorRows = []
const subjectRows = []
const ftsRows = []

kept.forEach((r, i) => {
  const seq = i + 1
  const posted = ts(r.datePublished ?? r.dateCreated)
  const withdrawn = r.reviewsState === 'withdrawn'
  const authors = r.authors ?? []
  for (const a of authors) {
    if (!people.has(a.id)) people.set(a.id, a)
    else if (a.orcid && !people.get(a.id).orcid) people.set(a.id, a)
  }
  const version = r.version ?? 1
  preprintRows.push(
    `(${[
      q(r.id),
      seq,
      q(r.title?.trim() || '(untitled)'),
      q(r.abstract),
      q(withdrawn ? 'withdrawn' : 'published'),
      version,
      q(posted),
      q(posted),
      q(ts(r.dateModified)),
      q(ts(r.dateWithdrawn)),
      q(withdrawn ? 'Withdrawn on OSF' : null),
      q(r.licenseId),
      q(r.doi),
      q(r.hasCoi),
      q(r.conflictOfInterestStatement),
      q(assertion(r.hasDataLinks)),
      json(r.dataLinks),
      q(assertion(r.hasPreregLinks)),
      json(r.preregLinks),
      json(r.tags),
      authors.length || r.contributorCount || 0,
      q(authors[0]?.name ?? null),
      q('osf'),
      q(r.osfUrl),
      q(r.downloadUrl),
    ].join(', ')})`,
  )
  versionRows.push(
    `(${[
      q(`${r.id}-v${version}`),
      q(r.id),
      version,
      q(r.title?.trim() || '(untitled)'),
      // The current version's abstract is the preprint's; storing it twice is 80 MB.
      'NULL',
      q(versionDoi(r.id, version, posted)),
      q(posted),
      q(withdrawn ? 'withdrawn' : 'published'),
      q(ts(r.dateWithdrawn)),
    ].join(', ')})`,
  )
  authors.forEach((a, pos) => authorRows.push(`(${q(r.id)}, ${q(a.id)}, ${pos})`))
  for (const s of new Set(r.subjectIds ?? [])) subjectRows.push(`(${q(r.id)}, ${q(s)})`)
  ftsRows.push(
    `(${seq}, ${q(r.title)}, ${q(r.abstract)}, ${q(authors.map((a) => a.name).join('; '))}, ${q((r.tags ?? []).join('; '))}, ${q(
      (r.subjectIds ?? [])
        .map((s) => subjectName.get(s))
        .filter(Boolean)
        .join('; '),
    )})`,
  )
})

insertRows(
  'INSERT OR REPLACE INTO people (id, name, orcid)',
  [...people.values()].map((p) => `(${q(p.id)}, ${q(p.name)}, ${q(p.orcid)})`),
)
insertRows(
  `INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at, version_posted_at, modified_at, withdrawn_at, withdrawal_reason, license_id, publication_doi, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags, author_count, first_author, source, osf_url, osf_download_url)`,
  preprintRows,
)
insertRows(
  'INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, doi, posted_at, state, withdrawn_at)',
  versionRows,
)
insertRows('INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position)', authorRows)
insertRows('INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id)', subjectRows)
insertRows('INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)', ftsRows)
flushFile()

console.log(
  `${kept.length} preprints (${records.length - kept.length} pending skipped), ${people.size} people, ` +
    `${subjects.length} subjects → ${fileNo} files in ${OUT}`,
)
