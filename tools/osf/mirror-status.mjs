#!/usr/bin/env node
/**
 * Where the manuscript copy job (src/worker/mirror.ts) has got to: the queue by status, current
 * files done, the job's state (paused, throttled, leased), recent runs, throughput and errors.
 * Read-only.
 *
 *   node tools/osf/mirror-status.mjs            # production (PSYARXIV_D1 for another database)
 *   node tools/osf/mirror-status.mjs --local    # the local dev database
 *
 * The job resumes by itself: files stay `pending` until the file store holds them, so after any stop it
 * carries on from the queue. To act on what this shows:
 *   - pause or resume, retry failed or not-found files: Admin → OSF import, Manuscript copies
 *   - stop for good: set MIRROR_FILES to "0" in kf.project.jsonc and deploy
 */
import { execFileSync } from 'node:child_process'

const target = process.argv.includes('--local') ? '--local' : '--remote'
// The local database is wrangler.jsonc's; the deployed one is the console's (PSYARXIV_D1 for
// staging's, `kf-sips-psyarxiv--staging--db`).
const DB =
  target === '--remote' ? (process.env.PSYARXIV_D1 ?? 'kf-sips-psyarxiv--db') : 'sips-psyarxiv'

function query(sql) {
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', DB, target, '--json', '--command', sql],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  )
  return JSON.parse(out)[0]?.results ?? []
}

const mb = (b) => `${Math.round((b ?? 0) / 1e6).toLocaleString('en')} MB`
const num = (v) => (v ?? 0).toLocaleString('en')

const [q] = query(`SELECT count(*) AS total, sum(status = 'done') AS done,
  sum(status = 'pending') AS pending, sum(status = 'failed') AS failed, sum(status = 'gone') AS gone,
  sum(CASE WHEN status = 'done' THEN size END) AS bytes,
  sum(latest) AS currentTotal, sum(latest AND status = 'done') AS currentDone FROM osf_files`)
console.log(`Queue: ${num(q.done)} of ${num(q.total)} copied (${mb(q.bytes)})`)
console.log(`  current files: ${num(q.currentDone)} of ${num(q.currentTotal)}`)
console.log(`  pending ${num(q.pending)} · failed ${num(q.failed)} · not found ${num(q.gone)}`)

const [st] = query(`SELECT value, updated_at AS at FROM osf_records WHERE key = 'mirror_state'`)
const state = st ? JSON.parse(st.value) : {}
const now = Date.now()
console.log(
  `State: ${
    state.manualPause
      ? 'paused by an admin'
      : state.pausedUntil > now
        ? `throttled until ${new Date(state.pausedUntil).toISOString()}`
        : state.leaseUntil > now
          ? 'a run is in progress'
          : 'idle between runs'
  }; last run ${state.lastRunAt ?? 'never'} copied ${state.lastRunCopied ?? 0}; queue seeded ${state.seededAt ?? 'never'}`,
)

const [hour] = query(`SELECT count(*) AS n, sum(size) AS b FROM osf_files
  WHERE status = 'done' AND copied_at >= datetime('now', '-1 hour')`)
if (hour.n) {
  const hoursLeft = (q.pending ?? 0) / hour.n
  console.log(
    `Last hour: ${num(hour.n)} files (${mb(hour.b)}); at that pace the rest take ${hoursLeft.toFixed(1)} h`,
  )
}

const runs = query(`SELECT started_at, copied, bytes, retried, gone, throttled, last_file_id, note
  FROM mirror_runs ORDER BY id DESC LIMIT 10`)
if (runs.length) {
  console.log('\nRecent runs (newest first):')
  for (const r of runs) {
    console.log(
      `  ${r.started_at}  copied ${String(r.copied).padStart(3)}  ${mb(r.bytes).padStart(8)}  retry ${r.retried}  gone ${r.gone}${r.throttled ? `  THROTTLED ${r.note ?? ''}` : ''}  last ${r.last_file_id ?? '–'}`,
    )
  }
}

const errors = query(`SELECT status, error, count(*) AS n FROM osf_files WHERE error IS NOT NULL
  GROUP BY status, error ORDER BY n DESC LIMIT 10`)
if (errors.length) {
  console.log('\nErrors:')
  for (const e of errors) console.log(`  ${num(e.n)} ${e.status}: ${e.error}`)
}
