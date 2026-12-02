/**
 * Copies imported manuscripts off OSF into the file store, a batch each minute from the Worker's cron
 * trigger. The queue is `osf_files`: one row per file revision of a public version, seeded
 * from `preprint_versions.file_history` (and re-seeded daily, so a re-import adds new files; an
 * import also clears the job's state, which seeds it on the next run).
 * The current file of each version goes first, newest versions first.
 *
 * Each copy is `osf/<OSF version id>/r<revision>` in the file store (`storage.ts`), with the original file
 * name and type. OSF throttles per IP with a bare 429: on one, the job pauses (doubling, up to an
 * hour) and picks up where it stopped. `MIRROR_FILES` is the off switch; admins can also pause it
 * from Staff → OSF migration, which sets `manualPause` in the state.
 *
 * Safe to stop and restart at any point: a file is `done` only after the store holds it at the length
 * OSF sent, keys are fixed (a repeat copy overwrites the same object), seeding only inserts
 * missing rows, and an interrupted run leaves its files `pending`. Each run that does anything
 * writes a `mirror_runs` row; `tools/osf/mirror-status.mjs` prints the queue and the log.
 *
 * The copies are served at `/files/osf/…` (files.ts, `serveOsfCopy`); writing them to an
 * Underlay collection is a later step.
 */
import type { WorkerEnv } from './env'
import { disposition } from './files'
import { files } from './storage'

const UA =
  'psyarxiv-migration/1 (Knowledge Futures; +https://github.com/knowledgefutures/sips-psyarxiv)'
/** Stop starting new copies after this long, so a run ends well inside the minute. */
const BUDGET_MS = 45_000
/**
 * How often the queue is seeded again. Seeding reads every published version's file history
 * (540k rows, about a second of D1 on the primary), which hourly came to 13M rows a day once the
 * copying was done (2026-11-17).
 */
const SEED_EVERY_MS = 24 * 3_600_000
/** A run that died without releasing its lease frees it after this long. */
const LEASE_MS = 5 * 60_000
const MAX_ATTEMPTS = 5
/** Longest a single download may take, headers to last byte, before it counts as a failure. */
const FETCH_TIMEOUT_MS = 90_000

interface MirrorState {
  seededAt?: string
  pausedUntil?: number
  backoffMs?: number
  leaseUntil?: number
  lastRunAt?: string
  lastRunCopied?: number
  /** Set from Staff → OSF migration; the job does nothing until it is cleared. */
  manualPause?: boolean
}

interface QueueRow {
  id: string
  osfVersionId: string
  revision: number
  url: string
  attempts: number
}

const SEED = `
  INSERT OR IGNORE INTO osf_files (id, preprint_id, osf_version_id, revision, latest, url, posted_at)
  SELECT v.osf_id || '/' || json_extract(r.value, '$.n'), v.preprint_id, v.osf_id,
    json_extract(r.value, '$.n'),
    json_extract(r.value, '$.n') = (SELECT max(json_extract(x.value, '$.n')) FROM json_each(v.file_history) x),
    json_extract(r.value, '$.url'), json_extract(r.value, '$.at')
  FROM preprint_versions v, json_each(v.file_history) r
  WHERE v.file_history IS NOT NULL AND v.osf_id IS NOT NULL AND v.state = 'published'
    AND json_extract(r.value, '$.url') IS NOT NULL`

/** The file revisions of one preprint's versions, queued for copying (the rolling OSF sync). */
export function seedCopiesOf(db: D1Database, preprintId: string): D1PreparedStatement {
  return db.prepare(`${SEED} AND v.preprint_id = ?`).bind(preprintId)
}

/** Whether any file waits to be copied (`osf_files_queue_idx`). */
const PENDING = `SELECT 1 FROM osf_files WHERE status = 'pending' LIMIT 1`

export async function readMirrorState(db: D1Database): Promise<MirrorState> {
  const r = await db
    .prepare(`SELECT value FROM osf_records WHERE key = 'mirror_state'`)
    .first<{ value: string }>()
  try {
    return r ? (JSON.parse(r.value) as MirrorState) : {}
  } catch {
    return {}
  }
}

export async function writeMirrorState(db: D1Database, s: MirrorState) {
  await db
    .prepare(
      `INSERT INTO osf_records (key, value) VALUES ('mirror_state', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    )
    .bind(JSON.stringify(s))
    .run()
}

/** The file name OSF's storage gives in Content-Disposition, or in the signed URL's parameter. */
function fileNameOf(res: Response): string | null {
  const fromUrl = new URL(res.url).searchParams.get('response-content-disposition')
  const cd = res.headers.get('content-disposition') ?? fromUrl ?? ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  if (star) {
    try {
      return decodeURIComponent(star[1]!.trim())
    } catch {
      /* fall through to the plain form */
    }
  }
  return /filename="?([^";]+)"?/i.exec(cd)?.[1]?.trim() ?? null
}

const TYPES: Record<string, string> = {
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

function typeOf(name: string | null, header: string | null): string {
  const ext = name?.split('.').pop()?.toLowerCase()
  if (ext && TYPES[ext]) return TYPES[ext]!
  if (header && !header.startsWith('application/octet-stream')) return header.split(';')[0]!
  return 'application/octet-stream'
}

type Outcome = { kind: 'done'; bytes: number } | { kind: 'gone' | 'retry' | 'throttled' }

async function setFailed(db: D1Database, row: QueueRow, error: string): Promise<Outcome> {
  const attempts = row.attempts + 1
  await db
    .prepare(
      `UPDATE osf_files SET attempts = ?, status = ?, error = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(attempts, attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', error.slice(0, 500), row.id)
    .run()
  console.warn(`[mirror] ${row.id} attempt ${attempts}: ${error.slice(0, 200)}`)
  return { kind: 'retry' }
}

async function copyOne(env: WorkerEnv, row: QueueRow): Promise<Outcome> {
  let res: Response
  try {
    // A stalled download must not hold the run (and its lease) open.
    res = await fetch(row.url, {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (err) {
    return setFailed(env.DB, row, `fetch: ${String(err)}`)
  }
  if (res.status === 429) {
    await res.body?.cancel()
    return { kind: 'throttled' }
  }
  if ([403, 404, 410].includes(res.status)) {
    await res.body?.cancel()
    await env.DB.prepare(
      `UPDATE osf_files SET status = 'gone', error = ?, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(`HTTP ${res.status}`, row.id)
      .run()
    console.warn(`[mirror] ${row.id} gone: HTTP ${res.status}`)
    return { kind: 'gone' }
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel()
    return setFailed(env.DB, row, `HTTP ${res.status}`)
  }
  const name = fileNameOf(res)
  const contentType = typeOf(name, res.headers.get('content-type'))
  const key = `osf/${row.osfVersionId}/r${row.revision}`
  const length = Number(res.headers.get('content-length'))
  try {
    // Streamed when OSF says how long it is (the store refuses a short or long body);
    // otherwise read whole first.
    const body = length > 0 ? res.body : await res.arrayBuffer()
    const obj = await files(env).put(key, body, {
      contentType,
      ...(length > 0 ? { size: length } : {}),
      // A header: OSF's names can hold line breaks and any script, which S3 refuses.
      ...(name ? { contentDisposition: disposition(contentType, name) } : {}),
      metadata: { source: asciiOnly(row.url), 'osf-version': row.osfVersionId },
    })
    await env.DB.prepare(
      `UPDATE osf_files SET status = 'done', r2_key = ?, file_name = ?, content_type = ?, size = ?,
         error = NULL, copied_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(key, name, contentType, obj.size, row.id)
      .run()
    return { kind: 'done', bytes: obj.size }
  } catch (err) {
    return setFailed(env.DB, row, `store: ${String(err)}`)
  }
}

/** One scheduled run: seed if due, then copy up to MIRROR_BATCH files, a few at a time. */
export async function mirrorBatch(env: WorkerEnv): Promise<void> {
  if (env.MIRROR_FILES !== '1') return
  const db = env.DB
  const state = await readMirrorState(db)
  const now = Date.now()
  if (state.manualPause || (state.pausedUntil ?? 0) > now || (state.leaseUntil ?? 0) > now) return
  const seedDue = !state.seededAt || now - Date.parse(state.seededAt) > SEED_EVERY_MS
  // Nothing to seed and nothing waiting: no lease to take, so no write. With every file copied,
  // the two state writes a minute were most of the job's cost.
  if (!seedDue && !(await db.prepare(PENDING).first())) return
  state.leaseUntil = now + LEASE_MS
  if (seedDue) {
    await db.prepare(SEED).run()
    state.seededAt = new Date().toISOString()
  }
  await writeMirrorState(db, state)

  const batch = Math.max(1, Math.min(200, Number(env.MIRROR_BATCH) || 30))
  const { results } = await db
    .prepare(
      `SELECT id, osf_version_id AS osfVersionId, revision, url, attempts FROM osf_files
       WHERE status = 'pending' ORDER BY latest DESC, posted_at DESC LIMIT ?`,
    )
    .bind(batch)
    .all<QueueRow>()

  // MIRROR_CONCURRENCY copies in flight, each worker taking the next row; a 429 stops them all.
  const concurrency = Math.max(1, Math.min(6, Number(env.MIRROR_CONCURRENCY) || 3))
  let copied = 0
  let bytes = 0
  let retried = 0
  let gone = 0
  let lastFileId: string | null = null
  let next = 0
  let throttled = false
  const worker = async () => {
    while (!throttled && next < results.length && Date.now() - now < BUDGET_MS) {
      const row = results[next++]!
      const outcome = await copyOne(env, row)
      if (outcome.kind === 'throttled') throttled = true
      else if (outcome.kind === 'gone') gone++
      else if (outcome.kind === 'retry') retried++
      else if (outcome.kind === 'done') {
        copied++
        bytes += outcome.bytes
        lastFileId = row.id
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  if (throttled) {
    state.backoffMs = Math.min((state.backoffMs ?? 30_000) * 2, 3_600_000)
    state.pausedUntil = Date.now() + state.backoffMs
    console.warn(`[mirror] OSF throttled; paused ${Math.round(state.backoffMs / 1000)} s`)
  } else if (copied) {
    delete state.backoffMs
  }
  // A pause set while this run was copying must survive its write-back.
  const current = await readMirrorState(db)
  if (current.manualPause) state.manualPause = true
  else delete state.manualPause
  state.leaseUntil = 0
  state.lastRunAt = new Date().toISOString()
  state.lastRunCopied = copied
  await writeMirrorState(db, state)
  if (copied || retried || gone || throttled) {
    await db
      .prepare(
        `INSERT INTO mirror_runs (started_at, finished_at, copied, bytes, retried, gone, throttled,
           last_file_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        new Date(now).toISOString(),
        state.lastRunAt,
        copied,
        bytes,
        retried,
        gone,
        throttled ? 1 : 0,
        lastFileId,
        throttled ? `paused ${Math.round((state.backoffMs ?? 0) / 1000)} s` : null,
      )
      .run()
  }
  console.log(
    `[mirror] copied ${copied} (${Math.round(bytes / 1e6)} MB), retry ${retried}, gone ${gone}${throttled ? ', throttled' : ''}`,
  )
}

/** Object metadata is printable ASCII only. */
function asciiOnly(s: string): string {
  return s.replace(/[^\x20-\x7e]/gu, encodeURIComponent)
}
