#!/usr/bin/env node
/**
 * Apply the catalog import to D1, file by file, in order.
 *
 *   node tools/import/load.mjs --local     # .wrangler/state
 *   node tools/import/load.mjs --remote    # production
 *   node tools/import/load.mjs --local --dir data/import-osf
 *
 * Run `build.mjs` first. Then rebuild the bulk dumps from the site (Admin → Data).
 */
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const target = process.argv.includes('--remote') ? '--remote' : '--local'
// --dir data/import-osf for the OSF import (tools/osf/build.mjs); data/import by default.
const dirArg = process.argv.indexOf('--dir')
const DIR = resolve(
  dirArg > -1 ? process.argv[dirArg + 1] : join(import.meta.dirname, '../../data/import'),
)
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()

// Each file is one transaction and safe to run again, so a transient D1 error (a storage
// timeout, "Not currently importing anything") is retried before the load gives up. A load that
// still fails can be rerun from the start.
for (const f of files) {
  for (let attempt = 1; ; attempt++) {
    console.log(`→ ${f}${attempt > 1 ? ` (attempt ${attempt})` : ''}`)
    try {
      execFileSync(
        'npx',
        ['wrangler', 'd1', 'execute', 'sips-psyarxiv', target, '--yes', `--file=${join(DIR, f)}`],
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
console.log(`Applied ${files.length} files (${target.slice(2)}).`)
