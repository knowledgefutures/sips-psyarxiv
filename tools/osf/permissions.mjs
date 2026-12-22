/**
 * Each imported preprint's OSF permissions: who could edit it on OSF.
 *
 *   node tools/osf/permissions.mjs            # writes data/import-osf-permissions/*.sql
 *   npx wrangler d1 execute <db> --local --file data/import-osf-permissions/permissions.sql
 *
 * On OSF every contributor of a preprint has a permission: `admin` (edit, new versions,
 * withdrawal), `write` (edit) or `read` (listed only). The import keeps the bibliographic
 * contributors as authors and drops the permission; this reads it back from the scrape
 * (`~/psyarxiv-osf`, or OSF_OUT), from each preprint's current public version, all contributors
 * with an OSF account included (an admin need not be an author). Unregistered contributors have
 * no account to claim with and are left out.
 *
 * The site reads `preprint_permissions` for rights (src/worker/submissions/access.ts): `admin`
 * and `write` may do what the submitter may; `read` lists the preprint under My preprints.
 * The file replaces the table's imported rows; run it again after a re-import. A preprint whose
 * access someone changed on this site keeps the rows it has.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { groupWorks, permissionRows } from './model.mjs'

const SRC = resolve(
  (process.env.OSF_OUT ?? join(homedir(), 'psyarxiv-osf')).replace(/^~/, homedir()),
)
const OUT = resolve(import.meta.dirname, '../../data/import-osf-permissions')

const read = (path) => JSON.parse(gunzipSync(readFileSync(join(SRC, path))).toString('utf8'))
const pages = (dir) =>
  existsSync(join(SRC, dir))
    ? readdirSync(join(SRC, dir))
        .filter((f) => f.endsWith('.json.gz'))
        .sort()
    : []

const versions = new Map()
for (const f of pages('preprints'))
  for (const r of read(`preprints/${f}`).data) versions.set(r.id, r)
const extra = new Map()
for (const f of pages('contributors'))
  extra.set(f.replace('.json.gz', ''), read(`contributors/${f}`).data)

const { catalog } = groupWorks(versions.values())
const rows = permissionRows(catalog, extra)

const CHANGED_HERE =
  "SELECT entity_id FROM events WHERE entity_type = 'preprint' AND kind = 'access_changed'"
const q = (s) => `'${String(s).replace(/'/g, "''")}'`
mkdirSync(OUT, { recursive: true })
const lines = [
  `DELETE FROM preprint_permissions WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf')
     AND preprint_id NOT IN (${CHANGED_HERE});`,
]
for (let i = 0; i < rows.length; i += 500) {
  const chunk = rows.slice(i, i + 500)
  lines.push(
    // The rows a changed preprint kept stay as they are.
    `INSERT OR IGNORE INTO preprint_permissions (preprint_id, person_id, permission) VALUES ${chunk
      .map((r) => `(${q(r.preprintId)}, ${q(r.personId)}, ${q(r.permission)})`)
      .join(', ')};`,
  )
}
writeFileSync(join(OUT, 'permissions.sql'), lines.join('\n') + '\n')
const by = rows.reduce((m, r) => ((m[r.permission] = (m[r.permission] ?? 0) + 1), m), {})
console.log(`${rows.length} permissions on ${catalog.length} preprints`, by)
