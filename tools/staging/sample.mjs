#!/usr/bin/env node
/**
 * Staging's database from production's: about a thousand preprints, with their versions,
 * authors, subjects, files and counts, and none of the personal data that stays in production
 * (accounts, email addresses, submissions in review, moderation, email, feedback, raw usage).
 * Planning: console-deploy-plan.md §7.
 *
 *   node tools/staging/sample.mjs prod.db [--size 1000] [--out data/staging]
 *
 * `prod.db` is production loaded into SQLite on this machine, from
 * `npx wrangler@latest d1 export <db> --remote --compatibility sqlite3_cli_only` and `sqlite3 prod.db <
 * prod.sql` (§6). It is opened read-only. Writes, in --out:
 *   - staging.sql  data only, each table emptied first (so it can be loaded again):
 *                  `npx wrangler d1 execute kf-sips-psyarxiv--staging--db --remote --file …`,
 *                  then Staff → Bulk data → Rebuild search index, and Rebuild all;
 *   - keys.txt     the file store keys to copy into staging's bucket, e.g.
 *                  `rclone copy prod:kf-sips-psyarxiv staging:kf-sips-psyarxiv--staging --files-from keys.txt`;
 *   - ids.txt      the preprints chosen.
 * Delete prod.db and prod.sql afterwards: they hold everything this leaves out.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(name)
  return i > -1 ? args[i + 1] : fallback
}
const source = args.find(
  (a) => !a.startsWith('--') && args[args.indexOf(a) - 1]?.startsWith('--') !== true,
)
if (!source) {
  console.error('usage: node tools/staging/sample.mjs prod.db [--size 1000] [--out data/staging]')
  process.exit(1)
}
const SIZE = Number(flag('--size', '1000'))
const OUT = resolve(flag('--out', join(import.meta.dirname, '../../data/staging')))

const db = new DatabaseSync(resolve(source), { readOnly: true })
const ids = (sql, ...params) =>
  db
    .prepare(sql)
    .all(...params)
    .map((r) => r.id)

// --- The sample ------------------------------------------------------------

const chosen = new Set()
const add = (list) => list.forEach((id) => chosen.add(id))
const PUBLISHED = `state = 'published'`

// The odd cases first, so a small sample still has them.
add(
  ids(
    `SELECT id FROM preprints WHERE current_version >= 4 AND ${PUBLISHED} ORDER BY random() LIMIT 20`,
  ),
)
add(
  ids(
    `SELECT id FROM preprints WHERE current_version >= 2 AND ${PUBLISHED} ORDER BY random() LIMIT 80`,
  ),
)
add(ids(`SELECT id FROM preprints WHERE state = 'withdrawn' ORDER BY random() LIMIT 40`))
add(
  ids(
    `SELECT id FROM preprints WHERE removed_at IS NOT NULL AND removal_category != 'osf' AND purged_at IS NULL ORDER BY random() LIMIT 9`,
  ),
)
add(ids(`SELECT id FROM preprints WHERE purged_at IS NOT NULL ORDER BY random() LIMIT 1`))
add(
  ids(
    `SELECT id FROM preprints WHERE publication_doi IS NOT NULL AND ${PUBLISHED} ORDER BY random() LIMIT 50`,
  ),
)
add(
  ids(`SELECT DISTINCT preprint_id AS id FROM osf_files WHERE status IN ('gone', 'failed')
       ORDER BY random() LIMIT 5`),
)
add(
  ids(`SELECT DISTINCT preprint_id AS id FROM preprint_versions WHERE file_revisions >= 2
       ORDER BY random() LIMIT 20`),
)
add(ids(`SELECT preprint_id AS id FROM osf_metrics ORDER BY downloads DESC LIMIT 10`))
add(
  ids(
    `SELECT id FROM preprints WHERE source = 'native' AND ${PUBLISHED} ORDER BY random() LIMIT 10`,
  ),
)
// Each version-DOI shape: OSF's `_v<n>`, an unversioned base DOI, none.
add(
  ids(
    `SELECT DISTINCT preprint_id AS id FROM preprint_versions WHERE doi LIKE '%\\_v%' ESCAPE '\\' ORDER BY random() LIMIT 10`,
  ),
)
add(
  ids(
    `SELECT DISTINCT preprint_id AS id FROM preprint_versions WHERE doi IS NOT NULL AND doi NOT LIKE '%\\_v%' ESCAPE '\\' ORDER BY random() LIMIT 10`,
  ),
)
add(
  ids(
    `SELECT DISTINCT preprint_id AS id FROM preprint_versions WHERE doi IS NULL ORDER BY random() LIMIT 10`,
  ),
)
// Two for every top-level subject.
for (const { id: subject } of db.prepare(`SELECT id FROM subjects WHERE depth = 0`).all()) {
  add(
    ids(
      `SELECT p.id FROM preprints p JOIN preprint_subjects s ON s.preprint_id = p.id
       WHERE s.subject_id = ? AND p.${PUBLISHED} ORDER BY random() LIMIT 2`,
      subject,
    ),
  )
}
// The rest: published OSF preprints by first-posted year, in proportion, at least 40 a year.
const years = db
  .prepare(
    `SELECT substr(first_posted_at, 1, 4) AS year, count(*) AS n FROM preprints
     WHERE ${PUBLISHED} AND first_posted_at IS NOT NULL GROUP BY year ORDER BY year`,
  )
  .all()
const total = years.reduce((s, y) => s + y.n, 0)
const room = Math.max(0, SIZE - chosen.size)
for (const y of years) {
  const want = Math.min(y.n, Math.max(40, Math.round((room * y.n) / Math.max(1, total))))
  add(
    ids(
      `SELECT id FROM preprints WHERE ${PUBLISHED} AND substr(first_posted_at, 1, 4) = ?
       ORDER BY random() LIMIT ?`,
      y.year,
      want,
    ),
  )
}
const sample = JSON.stringify([...chosen])

// --- The SQL ---------------------------------------------------------------

const IN_SAMPLE = `(SELECT value FROM json_each(?))`
/**
 * Each table copied: which rows, and the columns blanked on the way. Every other table stays
 * empty on staging: users, submissions and their authors, subjects and flags, withdrawal
 * requests, events, email_log, feedback, beta updates, usage_events, mirror_runs, orcid_cache.
 */
const TABLES = [
  { table: 'licenses' },
  { table: 'subjects' },
  { table: 'member_institutions' },
  { table: 'message_templates' },
  { table: 'moderation_checks' },
  {
    table: 'osf_records',
    where: `key IN ('provider', 'import_summary', 'moderation_stats', 'moderation_stats_weekly')`,
  },
  {
    table: 'preprints',
    where: `id IN ${IN_SAMPLE}`,
    blank: ['submitter_id', 'osf_submitter_id', 'removal_reason'],
  },
  { table: 'preprint_versions', where: `preprint_id IN ${IN_SAMPLE}`, blank: ['submission_id'] },
  {
    table: 'version_authors',
    where: `version_id IN (SELECT id FROM preprint_versions WHERE preprint_id IN ${IN_SAMPLE})`,
  },
  {
    table: 'version_subjects',
    where: `version_id IN (SELECT id FROM preprint_versions WHERE preprint_id IN ${IN_SAMPLE})`,
  },
  { table: 'preprint_authors', where: `preprint_id IN ${IN_SAMPLE}` },
  { table: 'preprint_subjects', where: `preprint_id IN ${IN_SAMPLE}` },
  {
    table: 'people',
    where: `id IN (SELECT person_id FROM preprint_authors WHERE preprint_id IN ${IN_SAMPLE}
      UNION SELECT a.person_id FROM version_authors a JOIN preprint_versions v ON v.id = a.version_id
      WHERE v.preprint_id IN ${IN_SAMPLE})`,
    // The account link, and OSF's profile (employment, education, links): not needed to test.
    blank: ['user_id', 'profile'],
  },
  { table: 'osf_metrics', where: `preprint_id IN ${IN_SAMPLE}` },
  { table: 'osf_files', where: `preprint_id IN ${IN_SAMPLE}` },
  {
    table: 'files',
    where: `hash IN (SELECT file_hash FROM preprint_versions WHERE preprint_id IN ${IN_SAMPLE})`,
    blank: ['uploaded_by'],
  },
  { table: 'usage_daily', where: `preprint_id IN ${IN_SAMPLE}` },
]

const lines = [
  '-- Staging sample from production, made by tools/staging/sample.mjs.',
  // Recomputed by the cron, and rebuilt from Staff → Bulk data.
  'DELETE FROM catalog_aggregates;',
  'DELETE FROM preprints_fts;',
]
const counts = {}
for (const { table, where, blank = [] } of TABLES) {
  const columns = db
    .prepare(`SELECT name FROM pragma_table_info(?)`)
    .all(table)
    .map((c) => c.name)
  if (!columns.length) throw new Error(`no table ${table} in ${source}`)
  const values = columns
    .map((c) => (blank.includes(c) ? `'NULL'` : `quote("${c}")`))
    .join(` || ', ' || `)
  const list = columns.map((c) => `"${c}"`).join(', ')
  const params = where?.includes('?') ? where.split('?').length - 1 : 0
  const rows = db
    .prepare(
      `SELECT 'INSERT INTO "${table}" (${list}) VALUES (' || ${values} || ');' AS s FROM "${table}"` +
        (where ? ` WHERE ${where}` : ''),
    )
    .all(...Array(params).fill(sample))
  lines.push(`DELETE FROM "${table}";`, ...rows.map((r) => r.s))
  counts[table] = rows.length
}

const keys = db
  .prepare(
    `SELECT r2_key AS key FROM osf_files WHERE status = 'done' AND r2_key IS NOT NULL
       AND preprint_id IN ${IN_SAMPLE}
     UNION SELECT 'files/' || file_hash FROM preprint_versions
       WHERE file_hash IS NOT NULL AND preprint_id IN ${IN_SAMPLE}
     ORDER BY key`,
  )
  .all(sample, sample)
  .map((r) => r.key)

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'staging.sql'), lines.join('\n') + '\n')
writeFileSync(join(OUT, 'keys.txt'), keys.join('\n') + '\n')
writeFileSync(join(OUT, 'ids.txt'), [...chosen].join('\n') + '\n')
console.log(JSON.stringify({ preprints: chosen.size, files: keys.length, rows: counts }, null, 1))
console.log(`→ ${OUT}`)
