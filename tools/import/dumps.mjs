#!/usr/bin/env node
/**
 * Build the yearly bulk files from the public API and upload them to the file store's bucket — the same files
 * Admin → Data builds, for when no admin session is at hand (after an import, from a terminal).
 *
 *   node tools/import/dumps.mjs --production                        # from www.psyarxiv.org
 *   PSYARXIV_BUCKET=kf-sips-psyarxiv--staging node tools/import/dumps.mjs   # from staging
 *
 * Each year: every published and withdrawn preprint first posted that year, as JSON Lines
 * (`format=jsonl`, 1,000 per request), gzipped, put at `dumps/psyarxiv-<year>.jsonl.gz` with
 * `wrangler r2 object put --remote`. Counts go into `dumps/manifest.json`, which the listing
 * reads because wrangler can't set custom metadata.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

import { remoteTarget } from '../remote-target.mjs'

// The console's bucket (kf/storage@1): --production, or PSYARXIV_BUCKET (tools/remote-target.mjs).
const bucket = remoteTarget('bucket')
const BUCKET = bucket.name
// Each environment's files from its own site.
const baseArg = process.argv.indexOf('--base')
const BASE =
  baseArg > -1
    ? process.argv[baseArg + 1]
    : bucket.production
      ? 'https://www.psyarxiv.org'
      : 'https://staging.psyarxiv.org'

const OUT = resolve(import.meta.dirname, '../../data/dumps')
const UA = 'psyarxiv-dumps/1'

async function json(path) {
  const res = await fetch(BASE + path, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${res.status} ${path}`)
  return res.json()
}

async function text(path) {
  const res = await fetch(BASE + path, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${res.status} ${path}`)
  return res.text()
}

mkdirSync(OUT, { recursive: true })
const stats = await json('/api/v1/stats')
const years = stats.byYear.map((y) => y.year)
const manifest = {}

for (const year of years) {
  const lines = []
  for (let page = 1; ; page++) {
    const q = `year_from=${year}&year_to=${year}&state=all&sort=oldest&format=jsonl&per_page=1000&page=${page}`
    const body = (await text(`/api/v1/preprints?${q}`)).trim()
    const batch = body ? body.split('\n') : []
    lines.push(...batch)
    if (batch.length < 1000) break
  }
  const name = `psyarxiv-${year}.jsonl.gz`
  const file = join(OUT, name)
  writeFileSync(file, gzipSync(lines.join('\n') + '\n'))
  execFileSync(
    'npx',
    [
      'wrangler',
      'r2',
      'object',
      'put',
      `${BUCKET}/dumps/${name}`,
      '--remote',
      '--file',
      file,
      '--content-type',
      'application/gzip',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
  manifest[name] = { records: lines.length, builtAt: new Date().toISOString() }
  console.log(`${name}: ${lines.length} records`)
}

const manifestFile = join(OUT, 'manifest.json')
writeFileSync(manifestFile, JSON.stringify(manifest, null, 1))
execFileSync(
  'npx',
  [
    'wrangler',
    'r2',
    'object',
    'put',
    `${BUCKET}/dumps/manifest.json`,
    '--remote',
    '--file',
    manifestFile,
    '--content-type',
    'application/json',
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
)
console.log(`Uploaded ${years.length} files and the manifest.`)
