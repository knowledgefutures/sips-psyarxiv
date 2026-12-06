#!/usr/bin/env node
/**
 * OSF's moderation statistics again, from the full scrape plus a delta scrape: the two
 * `osf_records` rows (`moderation_stats`, `moderation_stats_weekly`) behind the staff overview's
 * "Submissions and decisions" and Admin → OSF import. build.mjs computes them once from the full
 * scrape; delta.mjs adds events but leaves these alone, so the charts stopped where the full
 * scrape did.
 *
 *   node tools/osf/stats.mjs                    # → data/osf-stats/stats.sql, and a summary
 *   npx wrangler d1 execute <db> --remote --file data/osf-stats/stats.sql
 *
 * Reads `OSF_OUT` (default `~/psyarxiv-osf`) and `OSF_DELTA` (default `~/psyarxiv-osf-delta`).
 * Review actions and withdrawal requests are merged by id, the delta's copy winning. Writes two
 * `UPDATE`s, nothing else.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { moderationStatsOf, q } from './model.mjs'

const home = (p) => resolve(p.replace(/^~/, homedir()))
const FULL = home(process.env.OSF_OUT ?? '~/psyarxiv-osf')
const DELTA = home(process.env.OSF_DELTA ?? '~/psyarxiv-osf-delta')
const OUT = resolve(import.meta.dirname, '../../data/osf-stats')

const read = (root, path) => JSON.parse(gunzipSync(readFileSync(join(root, path))).toString('utf8'))
const pages = (root, dir) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir))
        .filter((f) => f.endsWith('.json.gz'))
        .sort()
    : []

function load(root) {
  const actions = new Map()
  for (const dir of ['actions', 'version_actions'])
    for (const f of pages(root, dir))
      for (const a of read(root, `${dir}/${f}`).data ?? []) actions.set(a.id, a)
  const requests = new Map()
  for (const f of pages(root, 'withdrawals'))
    for (const r of read(root, `withdrawals/${f}`).data ?? []) requests.set(r.id, r)
  return { actions, requests }
}

function byVersion(actions) {
  const out = new Map()
  for (const a of actions.values()) {
    const t = a.relationships?.target?.data?.id
    if (!t) continue
    if (!out.has(t)) out.set(t, [])
    out.get(t).push(a)
  }
  for (const list of out.values())
    list.sort((a, b) => a.attributes.date_created.localeCompare(b.attributes.date_created))
  return out
}

const full = load(FULL)
const delta = load(DELTA)
const actions = new Map([...full.actions, ...delta.actions])
const requests = new Map([...full.requests, ...delta.requests])
console.log(
  `actions: ${full.actions.size} full + ${delta.actions.size} delta → ${actions.size}; ` +
    `withdrawal requests: ${full.requests.size} + ${delta.requests.size} → ${requests.size}`,
)

const before = moderationStatsOf(byVersion(full.actions), [...full.requests.values()])
const after = moderationStatsOf(byVersion(actions), [...requests.values()])

// What changed, by week.
const was = new Map(before.weekly.map((w) => [w.period, w]))
const fmt = (w) =>
  w ? `${w.submitted}/${w.accepted}/${w.rejected}/${w.withdrawn}` : '–'.padStart(3)
console.log('\nweek        before (sub/acc/rej/wd)   after')
for (const w of after.weekly) {
  const b = was.get(w.period)
  if (fmt(b) !== fmt(w)) console.log(`${w.period}  ${fmt(b).padEnd(24)}  ${fmt(w)}`)
}
console.log(
  `\nlast week: ${before.weekly.at(-1)?.period} → ${after.weekly.at(-1)?.period}; ` +
    `last month: ${before.monthly.at(-1)?.period} → ${after.monthly.at(-1)?.period}`,
)

mkdirSync(OUT, { recursive: true })
const update = (key, value) =>
  `UPDATE osf_records SET value = ${q(JSON.stringify(value))} WHERE key = ${q(key)};`
const sql = [
  update('moderation_stats', after.monthly),
  update('moderation_stats_weekly', after.weekly),
]
for (const s of sql) console.log(`statement: ${s.length.toLocaleString('en')} bytes`)
writeFileSync(join(OUT, 'stats.sql'), `${sql.join('\n')}\n`)
console.log(`→ ${join(OUT, 'stats.sql')}`)
