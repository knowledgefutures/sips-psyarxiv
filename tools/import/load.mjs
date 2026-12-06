#!/usr/bin/env node
/**
 * Apply the catalog import to D1, file by file, in order.
 *
 *   node tools/import/load.mjs --local     # .wrangler/state
 *   node tools/import/load.mjs --remote    # production (PSYARXIV_D1 for another database)
 *   node tools/import/load.mjs --local --dir data/import-osf
 *
 * Run `build.mjs` first. Then rebuild the bulk dumps from the site (Admin → Data).
 *
 * `--remote` sends each file with `wrangler d1 execute --file`, D1's import API, which locks the
 * database while it runs: readers fail with "Currently processing an import job". Since launch,
 * load production with `--command` statements instead (docs/osf-migration.md).
 */
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const target = process.argv.includes('--remote') ? '--remote' : '--local'
// The local database is wrangler.jsonc's; the deployed one is the console's (PSYARXIV_D1 for
// staging's, `kf-sips-psyarxiv--staging--db`).
const DB =
  target === '--remote' ? (process.env.PSYARXIV_D1 ?? 'kf-sips-psyarxiv--db') : 'sips-psyarxiv'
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

/**
 * The manuscript copy job (src/worker/mirror.ts) writes to D1 every few seconds, and D1's file
 * import fails alongside it ("Not currently importing anything"). So a load pauses the job
 * through its state row, waits for any run in progress to finish, and resumes it afterwards,
 * unless it was already paused.
 */
function pauseCopies() {
  const [row] = sql(`SELECT value FROM osf_records WHERE key = 'mirror_state'`)
  if (!row) return false
  if (JSON.parse(row.value).manualPause) return false
  sql(
    `UPDATE osf_records SET value = json_set(value, '$.manualPause', json('true')) WHERE key = 'mirror_state'`,
  )
  for (let i = 0; i < 20; i++) {
    const s = JSON.parse(sql(`SELECT value FROM osf_records WHERE key = 'mirror_state'`)[0].value)
    if (s.manualPause && !(s.leaseUntil > Date.now())) break
    if (!s.manualPause) {
      sql(
        `UPDATE osf_records SET value = json_set(value, '$.manualPause', json('true')) WHERE key = 'mirror_state'`,
      )
    }
    console.log('  waiting for the copy job to finish its run…')
    execFileSync('sleep', ['15'])
  }
  console.log('Copy job paused for the load.')
  return true
}

function resumeCopies() {
  sql(
    `UPDATE osf_records SET value = json_remove(value, '$.manualPause') WHERE key = 'mirror_state'`,
  )
  console.log('Copy job resumed.')
}

const paused = target === '--remote' ? pauseCopies() : false

// Each file is one transaction and safe to run again, so a transient D1 error (a storage
// timeout, "Not currently importing anything") is retried before the load gives up. A load that
// still fails can be rerun from the start.
try {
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
} finally {
  if (paused) resumeCopies()
}
console.log(`Applied ${files.length} files (${target.slice(2)}).`)
