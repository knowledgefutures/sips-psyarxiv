#!/usr/bin/env node
/**
 * OSF's view and download counts into `osf_metrics`, from a metrics snapshot.
 *
 *   node tools/osf/metrics.mjs [YYYY-MM-DD]     # default: the newest snapshot
 *   node tools/import/load.mjs --remote --dir data/import-osf-metrics
 *
 * Reads `~/psyarxiv-osf/metrics/<date>.jsonl` (`scrape.mjs metrics`; a snapshot still being
 * written is fine, what is there loads) and writes one SQL file that replaces the table whole,
 * as one transaction. Run it again on the final snapshot taken after the switchover.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const OSF = resolve(
  (process.env.OSF_OUT ?? join(homedir(), 'psyarxiv-osf')).replace(/^~/, homedir()),
)
const OUT = join(import.meta.dirname, '../../data/import-osf-metrics')

const dir = join(OSF, 'metrics')
const snapshots = existsSync(dir)
  ? readdirSync(dir)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
      .sort()
  : []
const wanted = process.argv[2]
const name = wanted ? `${wanted}.jsonl` : snapshots.at(-1)
if (!name || !snapshots.includes(name)) {
  console.error(`No snapshot ${wanted ?? ''} in ${dir}; have: ${snapshots.join(', ') || 'none'}`)
  process.exit(1)
}

/** One row per version; a later line for the same id (a retry) wins. */
const rows = new Map()
let skipped = 0
for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
  if (!line.trim()) continue
  let r
  try {
    r = JSON.parse(line)
  } catch {
    continue // a line cut off by a stop mid-write
  }
  const m = /^([0-9a-z]+)_v(\d+)$/.exec(r.id ?? '')
  if (!m || r.error || r.status || typeof r.views !== 'number') {
    skipped++
    continue
  }
  rows.set(r.id, { id: r.id, preprint: m[1], version: Number(m[2]), ...r })
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`
const lines = ['DELETE FROM osf_metrics;']
const all = [...rows.values()]
for (let i = 0; i < all.length; i += 500) {
  const values = all
    .slice(i, i + 500)
    .map(
      (r) => `(${q(r.id)}, ${q(r.preprint)}, ${r.version}, ${r.views}, ${r.downloads}, ${q(r.at)})`,
    )
  lines.push(
    `INSERT INTO osf_metrics (osf_id, preprint_id, version, views, downloads, captured_at) VALUES\n${values.join(',\n')};`,
  )
}
mkdirSync(OUT, { recursive: true })
for (const f of readdirSync(OUT)) if (f.endsWith('.sql')) writeFileSync(join(OUT, f), '')
writeFileSync(join(OUT, '0001_osf_metrics.sql'), lines.join('\n') + '\n')

const views = all.reduce((n, r) => n + r.views, 0)
const downloads = all.reduce((n, r) => n + r.downloads, 0)
console.log(
  `${name}: ${all.length} versions (${skipped} skipped: errors or gone), ${views} views, ${downloads} downloads → ${OUT}`,
)
