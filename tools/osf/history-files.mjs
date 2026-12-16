#!/usr/bin/env node
/**
 * Copy the manuscripts of OSF history submissions (rejected and canceled versions, never posted,
 * so never among the copies of posted files) into the file store, the way uploads are
 * kept: `files/<sha256>` with a `files` row, and the submission's `file_hash`, `file_name`,
 * `file_size` and `file_mime` set. The review screen then shows them like any submission's file,
 * to moderators and admins only (files.ts `access`).
 *
 * OSF serves these only to a provider moderator, and only through WaterButler
 * (`files.osf.io/v1/resources/<version>/providers/osfstorage/<file>`); osf.io/download refuses.
 *
 *   OSF_API_TOKEN=… node tools/osf/history-files.mjs --production [--states rejected,canceled] [--limit N]
 *
 * Progress is `~/psyarxiv-osf-history-files/progress.jsonl` (one line per submission, written once
 * D1 has it), so a run stopped at any point picks up where it was. Objects go up with
 * `wrangler r2 object put --remote`; rows with `wrangler d1 execute --remote --command`, a few at a
 * time (never `--file`, which locks the live database). `--production`, or PSYARXIV_D1 and
 * PSYARXIV_BUCKET for staging's (tools/remote-target.mjs).
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'

import { remoteTarget } from '../remote-target.mjs'

const run = promisify(execFile)
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : dflt
}
const STATES = arg('states', 'rejected').split(',')
const LIMIT = Number(arg('limit', '0'))
const CONCURRENCY = Number(arg('concurrency', '4'))
const db = remoteTarget('d1')
const bucket = remoteTarget('bucket')
// Rows and the objects they name go to one environment, never staging's rows over production's
// objects.
if (db.production !== bucket.production) {
  console.error('The database and the bucket must both be production’s or both staging’s.')
  process.exit(1)
}
const DB = db.name
const BUCKET = bucket.name
const TOKEN = process.env.OSF_API_TOKEN
if (!TOKEN) throw new Error('OSF_API_TOKEN is required (a PsyArXiv moderator’s token)')
const REPO = process.env.PSYARXIV_REPO ?? resolve(import.meta.dirname, '../..')
const WRANGLER = join(REPO, 'node_modules/.bin/wrangler')
const OUT = join(homedir(), 'psyarxiv-osf-history-files')
const TMP = join(OUT, 'tmp')
// Per environment: production's keeps the name of the 2026-12-11/12 run's.
const PROGRESS = join(OUT, db.production ? 'progress.jsonl' : 'progress-staging.jsonl')
const SCRAPES = ['psyarxiv-osf', 'psyarxiv-osf-delta'].map((d) => join(homedir(), d, 'preprints'))
const UA =
  'psyarxiv-migration/1 (Knowledge Futures; +https://github.com/knowledgefutures/sips-psyarxiv)'
const FLUSH_EVERY = 20
const MAX_TRIES = 4

mkdirSync(TMP, { recursive: true })
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// --- What is left ---------------------------------------------------------------------------

async function d1(sql) {
  const { stdout } = await run(
    WRANGLER,
    ['d1', 'execute', DB, '--remote', '--json', '--command', sql],
    { cwd: REPO, maxBuffer: 256 * 1024 * 1024 },
  )
  return JSON.parse(stdout)
}

const states = STATES.map((s) => `'${s.replace(/'/g, '')}'`).join(',')
const [{ results: todoAll }] = await d1(
  `SELECT id, osf_id AS osfId FROM submissions WHERE source = 'osf' AND state IN (${states})
   AND file_hash IS NULL AND osf_id IS NOT NULL ORDER BY submitted_at DESC`,
)
const seen = new Map()
if (existsSync(PROGRESS)) {
  for (const line of readFileSync(PROGRESS, 'utf8').split('\n')) {
    if (!line) continue
    const r = JSON.parse(line)
    seen.set(r.id, r)
  }
}
// `gone` and `nofile` are final. A `done` one without a file here lost it to a re-import: its
// object is still stored, so only the row is written again.
const rewrite = todoAll.filter((r) => seen.get(r.id)?.status === 'done').map((r) => seen.get(r.id))
// A 403 is retried: OSF answers some requests with one while it throttles.
const final = (r) =>
  ['nofile', 'done'].includes(r?.status) || (r?.status === 'gone' && r.error !== 'HTTP 403')
let todo = todoAll.filter((r) => !final(seen.get(r.id)))
if (LIMIT) todo = todo.slice(0, LIMIT)
log(`${todoAll.length} without a file (${STATES.join(', ')}); ${todo.length} to try`)

// The primary file of each OSF version, from the scrape; the API for any it lacks.
const fileOf = new Map()
for (const dir of SCRAPES) {
  if (!existsSync(dir)) continue
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json.gz'))) {
    try {
      for (const v of JSON.parse(gunzipSync(readFileSync(join(dir, f)))).data ?? []) {
        const id = v.relationships?.primary_file?.data?.id
        if (id) fileOf.set(v.id, id)
      }
    } catch {
      /* a partial page: the API covers it */
    }
  }
}

// --- OSF ------------------------------------------------------------------------------------

let pauseUntil = 0
let backoff = 60_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function osf(url, opts = {}) {
  for (;;) {
    const wait = pauseUntil - Date.now()
    if (wait > 0) await sleep(wait)
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${TOKEN}`, 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(180_000),
      ...opts,
    })
    if (res.status !== 429) {
      if (res.ok) backoff = 60_000
      return res
    }
    await res.body?.cancel()
    if (pauseUntil <= Date.now()) {
      pauseUntil = Date.now() + backoff
      log(`throttled by OSF; pausing ${backoff / 1000}s`)
      backoff = Math.min(backoff * 2, 3_600_000)
    }
  }
}

async function primaryFile(osfId) {
  if (fileOf.has(osfId)) return fileOf.get(osfId)
  const res = await osf(`https://api.osf.io/v2/preprints/${osfId}/`)
  if ([404, 410].includes(res.status)) return null
  if (!res.ok) throw new Error(`preprint HTTP ${res.status}`)
  return (await res.json()).data?.relationships?.primary_file?.data?.id ?? null
}

// The rules the copies of posted files used for names and types.
function fileNameOf(res) {
  const cd = res.headers.get('content-disposition') ?? ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
      /* fall through */
    }
  }
  return /filename="?([^";]+)"?/i.exec(cd)?.[1]?.trim() ?? null
}
const TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  txt: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
}
function typeOf(name, header) {
  const ext = name?.split('.').pop()?.toLowerCase()
  if (ext && TYPES[ext]) return TYPES[ext]
  if (header && !header.startsWith('application/octet-stream')) return header.split(';')[0]
  return 'application/octet-stream'
}

// --- One submission -------------------------------------------------------------------------

const ready = []
const record = (r) =>
  appendFileSync(PROGRESS, JSON.stringify({ ...r, at: new Date().toISOString() }) + '\n')
const counts = { done: 0, gone: 0, nofile: 0, error: 0, bytes: 0 }

async function copy({ id, osfId }) {
  const fid = await primaryFile(osfId)
  if (!fid) return (record({ id, osfId, status: 'nofile' }), counts.nofile++)
  const res = await osf(`https://files.osf.io/v1/resources/${osfId}/providers/osfstorage/${fid}`)
  if ([403, 404, 410].includes(res.status)) {
    await res.body?.cancel()
    counts.gone++
    return record({ id, osfId, fid, status: 'gone', error: `HTTP ${res.status}` })
  }
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`HTTP ${res.status}`)
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  const length = Number(res.headers.get('content-length'))
  if (length > 0 && bytes.length !== length) throw new Error(`short: ${bytes.length}/${length}`)
  const hash = createHash('sha256').update(bytes).digest('hex')
  const name =
    // oxlint-disable-next-line no-control-regex -- OSF names can hold line breaks
    (fileNameOf(res) ?? 'manuscript').replace(/[\x00-\x1f\x7f]/g, ' ').trim() || 'manuscript'
  const mime = typeOf(name, res.headers.get('content-type'))
  const tmp = join(TMP, hash)
  writeFileSync(tmp, bytes)
  try {
    await run(
      WRANGLER,
      [
        'r2',
        'object',
        'put',
        `${BUCKET}/files/${hash}`,
        '--remote',
        '--file',
        tmp,
        '--content-type',
        mime,
      ],
      { cwd: REPO },
    )
  } finally {
    rmSync(tmp, { force: true })
  }
  counts.bytes += bytes.length
  ready.push({ id, osfId, fid, hash, name, size: bytes.length, mime })
  if (ready.length >= FLUSH_EVERY) await flush()
}

// --- D1 -------------------------------------------------------------------------------------

const q = (s) => (s == null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`)
let flushing = Promise.resolve()
function flush() {
  flushing = flushing.then(async () => {
    const rows = ready.splice(0)
    if (!rows.length) return
    const sql = rows
      .map(
        (r) =>
          `INSERT OR IGNORE INTO files (hash, size, mime_type, uploaded_by) VALUES (${q(r.hash)}, ${r.size}, ${q(r.mime)}, NULL);` +
          `UPDATE submissions SET file_hash = ${q(r.hash)}, file_name = ${q(r.name)}, file_size = ${r.size}, file_mime = ${q(r.mime)} WHERE id = ${q(r.id)} AND file_hash IS NULL;`,
      )
      .join('\n')
    for (let i = 1; ; i++) {
      try {
        await d1(sql)
        break
      } catch (err) {
        if (i >= 5) {
          log(
            `D1 write failed for ${rows.map((r) => r.id).join(' ')}: ${String(err).slice(0, 300)}`,
          )
          return
        }
        await sleep(5_000 * i)
      }
    }
    for (const r of rows) record({ ...r, status: 'done' })
    counts.done += rows.length
  })
  return flushing
}

// --- Run ---------------------------------------------------------------------------------

if (rewrite.length) {
  log(`${rewrite.length} copied before; writing their rows again`)
  for (const r of rewrite) {
    ready.push({
      id: r.id,
      osfId: r.osfId,
      fid: r.fid,
      hash: r.hash,
      name: r.name,
      size: r.size,
      mime: r.mime,
    })
    if (ready.length >= FLUSH_EVERY) await flush()
  }
  await flush()
}

let next = 0
const started = Date.now()
const ticker = setInterval(() => {
  const mins = (Date.now() - started) / 60_000
  log(
    `${next}/${todo.length} started; done ${counts.done}, gone ${counts.gone}, no file ${counts.nofile}, errors ${counts.error}; ` +
      `${(counts.bytes / 1e9).toFixed(2)} GB, ${(counts.done / mins).toFixed(1)}/min`,
  )
}, 60_000)

await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (next < todo.length) {
      const item = todo[next++]
      for (let t = 1; ; t++) {
        try {
          await copy(item)
          break
        } catch (err) {
          if (t >= MAX_TRIES) {
            counts.error++
            record({ ...item, status: 'error', error: String(err).slice(0, 300) })
            log(`${item.osfId}: ${String(err).slice(0, 200)}`)
            break
          }
          await sleep(5_000 * t)
        }
      }
    }
  }),
)
await flush()
await flushing
clearInterval(ticker)
log(
  `finished: done ${counts.done}, gone ${counts.gone}, no file ${counts.nofile}, errors ${counts.error}, ${(counts.bytes / 1e9).toFixed(2)} GB`,
)
