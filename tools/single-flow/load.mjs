#!/usr/bin/env node
/**
 * Send the import's statements to a deployed database, a chunk at a time (planning:
 * sips/psyarxiv/doi-single-flow.md, step 7). Never `--file`, which locks the live database: each
 * chunk goes through `wrangler d1 execute --remote --command`, one after another.
 *
 *   node tools/single-flow/load.mjs --production <dir> [--only version_authors] [--from 1200] [--limit 1]
 *   PSYARXIV_D1=kf-sips-psyarxiv--staging--db node tools/single-flow/load.mjs <dir>
 *
 * <dir> holds the import's files. They go in this order (the review's, 2026-12-17): the journal
 * DOI fixes, the author entries, the licenses, the history events, and the DOI rows last, so no
 * DOI can be sent before its authors are frozen. Every statement is conditional and safe to run
 * again, so a chunk that fails is simply run again; `--from` starts a file at a chunk.
 * Progress goes to <dir>/load.log.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { remoteTarget } from '../remote-target.mjs'

const FILES = [
  'journal-fixes.sql',
  'version_authors.sql',
  'version_licenses.sql',
  'events.sql',
  'version_dois.sql',
]
const MAX_BYTES = 80_000
const MAX_STATEMENTS = 100

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i > -1 ? args[i + 1] : undefined
}
const dir = args.find(
  (a, i) => !a.startsWith('--') && !['--only', '--from', '--limit'].includes(args[i - 1]),
)
if (!dir) {
  console.error(
    'usage: load.mjs [--production] <dir> [--only <file>] [--from <chunk>] [--limit <n>]',
  )
  process.exit(1)
}
const target = remoteTarget('d1')
const only = opt('--only')
const from = Number(opt('--from') ?? 0)
const limit = opt('--limit') ? Number(opt('--limit')) : Infinity
const log = (line) => {
  console.log(line)
  appendFileSync(join(dir, 'load.log'), `${new Date().toISOString()} ${line}\n`)
}
const wrangler = join(import.meta.dirname, '../../node_modules/.bin/wrangler')

log(`target ${target.name}${target.production ? ' (production)' : ''}`)
let sent = 0
for (const file of FILES) {
  if (only && !file.startsWith(only)) continue
  const path = join(dir, file)
  if (!existsSync(path)) {
    log(`${file}: none`)
    continue
  }
  const statements = readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const chunks = []
  let chunk = []
  let bytes = 0
  for (const s of statements) {
    if (chunk.length && (chunk.length >= MAX_STATEMENTS || bytes + s.length > MAX_BYTES)) {
      chunks.push(chunk)
      chunk = []
      bytes = 0
    }
    chunk.push(s)
    bytes += s.length + 1
  }
  if (chunk.length) chunks.push(chunk)
  log(`${file}: ${statements.length} statements in ${chunks.length} chunks`)
  for (let i = only ? from : 0; i < chunks.length; i++) {
    if (sent >= limit) {
      log(`stopped at the limit: ${file} chunk ${i}`)
      process.exit(0)
    }
    for (let attempt = 1; ; attempt++) {
      try {
        execFileSync(
          wrangler,
          ['d1', 'execute', target.name, '--remote', '--json', '--command', chunks[i].join('\n')],
          { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
        )
        break
      } catch (err) {
        const message = String(err.stderr ?? err.message).slice(0, 400)
        if (attempt >= 3) {
          log(`FAILED ${file} chunk ${i}: ${message}`)
          log(`resume: --only ${file.replace('.sql', '')} --from ${i}`)
          process.exit(1)
        }
        log(`retry ${file} chunk ${i} (${attempt}): ${message}`)
        execFileSync('sleep', [String(5 * attempt)])
      }
    }
    sent++
    if (i % 25 === 0 || i === chunks.length - 1) log(`${file}: chunk ${i + 1} of ${chunks.length}`)
  }
}
log('done')
