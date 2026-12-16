#!/usr/bin/env node
/**
 * Apply the catalog import to D1, file by file, in order.
 *
 *   node tools/import/load.mjs --local --dir data/import-osf         # .wrangler/state
 *   PSYARXIV_D1=kf-sips-psyarxiv--staging--db node tools/import/load.mjs --remote --dir …
 *
 * Run `tools/osf/build.mjs` first. Then rebuild the bulk dumps from the site (Admin → Data).
 *
 * Never production: each file goes through `wrangler d1 execute --file`, D1's import API, which
 * locks the database while it runs (readers fail with "Currently processing an import job"), and
 * a full OSF load rewrites every OSF-era version, DOIs fixed since included. Load production with
 * `--command` statements instead (docs/osf-migration.md). `--remote` takes the database from
 * PSYARXIV_D1 and refuses production's.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { remoteTarget } from '../remote-target.mjs'

const target = process.argv.includes('--remote') ? '--remote' : '--local'
// The local database is wrangler.jsonc's; a deployed one is named (tools/remote-target.mjs).
let DB = 'sips-psyarxiv'
if (target === '--remote') {
  const remote = remoteTarget('d1')
  if (remote.production) {
    console.error(
      'load.mjs never loads production: --file locks the live database. Use --command statements (docs/osf-migration.md).',
    )
    process.exit(1)
  }
  DB = remote.name
}
// --dir data/import-osf for the OSF import (tools/osf/build.mjs); data/import by default.
const dirArg = process.argv.indexOf('--dir')
const DIR = resolve(
  dirArg > -1 ? process.argv[dirArg + 1] : join(import.meta.dirname, '../../data/import'),
)
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()

function sql(command) {
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', DB, target, '--json', '--command', command],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  )
  return JSON.parse(out)[0]?.results ?? []
}

// Each file is one transaction and safe to run again, so a transient D1 error (a storage
// timeout, "Not currently importing anything") is retried before the load gives up. A load that
// still fails can be rerun from the start.
for (const f of files) {
  for (let attempt = 1; ; attempt++) {
    console.log(`→ ${f}${attempt > 1 ? ` (attempt ${attempt})` : ''}`)
    try {
      execFileSync(
        'npx',
        ['wrangler', 'd1', 'execute', DB, target, '--yes', `--file=${join(DIR, f)}`],
        { stdio: ['ignore', 'inherit', 'inherit'] },
      )
      break
    } catch (err) {
      if (attempt >= 3) throw err
      console.log(`  ${f} failed; retrying in ${attempt * 30} s`)
      execFileSync('sleep', [String(attempt * 30)])
    }
  }
}
// The stored catalog counts (src/worker/catalog/aggregates.ts) are recomputed on a change
// and otherwise only daily; this load bypasses the Worker, so mark the change here.
sql(
  `INSERT INTO catalog_aggregates (key, value, computed_at) VALUES ('changed', 'null', datetime('now'))
   ON CONFLICT(key) DO UPDATE SET computed_at = excluded.computed_at`,
)
console.log(`Applied ${files.length} files (${target.slice(2)}).`)
