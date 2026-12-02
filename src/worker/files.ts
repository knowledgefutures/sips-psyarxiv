/**
 * Uploaded files: manuscripts, in the file store (`storage.ts`) at `files/<sha256>`, served at
 * `/files/<hash>/<name>`.
 * Imported OSF manuscripts, copied by `mirror.ts` to `osf/<OSF version id>/r<revision>`, are
 * served at `/files/osf/<version id>/<revision>/<name>` under the same rules.
 *
 * Who may read one:
 *  - a file of a published or withdrawn version: anyone. Withdrawal changes the metadata (a
 *    banner, a "Withdrawn:" title), not who can read the files (Travis, 2026-11-24);
 *  - a file of a preprint withdrawn with its files removed (`preprints.removed_at`, once #82's
 *    removed preprints): admins only, until an admin purges it;
 *  - a submission's file: its submitter and moderators.
 * Everyone else gets 404, so a private file's existence isn't confirmed.
 */
import { isStorageError, parseRange, type ObjectBody } from '@knowledgefutures/sdk/storage'
import type { Context } from 'hono'

import { isAdmin, isModerator, type Role } from '~/shared/roles'

import type { AppEnv, WorkerEnv } from './env'
import { sendGaugeEvent } from './gauge'
import { HttpError } from './http'
import { files, httpEtag } from './storage'
import { countsAsFetch, recordUsage, splitOsfVersionId } from './usage'

export const FILE_PREFIX = 'files/'

/** What an author may upload (S19): PDF, Word, Markdown, plain text. */
export const ALLOWED_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/markdown': 'md',
  'text/plain': 'txt',
  'application/vnd.oasis.opendocument.text': 'odt',
}
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

/** Types a browser may show in place. Not HTML or SVG, which can carry script. */
const INLINE_TYPES = /^(application\/pdf|text\/plain|text\/markdown|image\/(png|jpe?g|gif|webp))$/i

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function fileUrl(hash: string, fileName: string): string {
  return `/files/${hash}/${encodeURIComponent(fileName)}`
}

/** Store bytes once per hash, and record them. */
export async function putFile(
  env: WorkerEnv,
  bytes: ArrayBuffer,
  mimeType: string,
  uploadedBy: string,
): Promise<{ hash: string; size: number }> {
  const hash = await sha256Hex(bytes)
  const exists = await env.DB.prepare('SELECT 1 FROM files WHERE hash = ?').bind(hash).first()
  if (!exists) {
    await files(env).put(FILE_PREFIX + hash, bytes, { contentType: mimeType })
    await env.DB.prepare(
      'INSERT OR IGNORE INTO files (hash, size, mime_type, uploaded_by) VALUES (?, ?, ?, ?)',
    )
      .bind(hash, bytes.byteLength, mimeType, uploadedBy)
      .run()
  }
  return { hash, size: bytes.byteLength }
}

/** A published version a public file belongs to, for counting its downloads. */
type PublishedVersion = { preprintId: string; version: number }

/**
 * `public` when anyone may read it (a published version, returned too), `private` for the few
 * who may.
 */
async function access(
  c: Context<AppEnv>,
  hash: string,
): Promise<{ who: 'public'; version: PublishedVersion } | { who: 'private' } | null> {
  const user = c.get('user')
  // CROSS JOIN pins the order: find the version by its file (indexed), then its preprint. Led
  // by `preprints.state` instead, this walked every published preprint (430 ms a download).
  const published = await c.env.DB.prepare(
    `SELECT v.preprint_id AS preprintId, v.version FROM preprint_versions v
     CROSS JOIN preprints p ON p.id = v.preprint_id
     WHERE v.file_hash = ? AND v.state IN ('published', 'withdrawn')
       AND p.state IN ('published', 'withdrawn') AND p.removed_at IS NULL
     ORDER BY v.version DESC LIMIT 1`,
  )
    .bind(hash)
    .first<PublishedVersion>()
  if (published) return { who: 'public', version: published }
  if (!user) return null
  if (isAdmin(user.role)) return { who: 'private' }
  // Removed files are for admins only, the preprint's own submitter included (#82).
  const removed = await c.env.DB.prepare(
    `SELECT 1 FROM preprint_versions v CROSS JOIN preprints p ON p.id = v.preprint_id
     WHERE v.file_hash = ? AND p.removed_at IS NOT NULL LIMIT 1`,
  )
    .bind(hash)
    .first()
  if (removed) return null
  if (isModerator(user.role)) return { who: 'private' }
  // Their own submission's file, or one they are a co-author of (submissions/access.ts).
  const own = await c.env.DB.prepare(
    `SELECT 1 FROM submissions s WHERE s.file_hash = ?1 AND (s.submitter_id = ?2 OR EXISTS (
       SELECT 1 FROM submission_authors sa WHERE sa.submission_id = s.id AND sa.user_id = ?2
         AND (sa.access = 'edit' OR s.submitted_at IS NOT NULL))) LIMIT 1`,
  )
    .bind(hash, user.id)
    .first()
  return own ? { who: 'private' } : null
}

/** Count a public file request as a download, or a read when the page's viewer asked. */
function countFetch(c: Context<AppEnv>, v: PublishedVersion): void {
  if (!countsAsFetch(c.req.method, c.req.header('Range'))) return
  const kind = c.req.query('read') === '1' ? 'read' : 'download'
  recordUsage(c, { ...v, kind })
  sendGaugeEvent(c, { ...v, kind })
}

/**
 * `Content-Disposition`: inline only for types a browser may show safely, with the name both
 * in plain ASCII and in full (RFC 6266), since a header value can't carry other characters.
 */
export function disposition(type: string, name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '')
  const how = INLINE_TYPES.test(type) ? 'inline' : 'attachment'
  return `${how}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/**
 * Read a stored file for a request, honoring a single `Range`. Null when there is no such
 * object; a 416 Response when the range starts past its end.
 */
async function read(c: Context<AppEnv>, key: string): Promise<ObjectBody | Response | null> {
  const range = parseRange(c.req.header('Range') ?? null)
  try {
    return await files(c.env).get(key, range ? { range } : undefined)
  } catch (err) {
    if (!isStorageError(err) || err.code !== 'range_not_satisfiable') throw err
    const head = await files(c.env).head(key)
    if (!head) return null
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${head.size}`, 'Accept-Ranges': 'bytes' },
    })
  }
}

/** Stream a stored file, as a 206 when a range was served, with the type and caching given. */
function respond(obj: ObjectBody, type: string, name: string, cacheControl: string): Response {
  const headers = new Headers({
    'Content-Type': type,
    'Content-Disposition': disposition(type, name),
    'Accept-Ranges': 'bytes',
    ETag: httpEtag(obj.etag),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
  })
  // A file that isn't shown in place (HTML among them) runs no script even if opened.
  if (!INLINE_TYPES.test(type)) headers.set('Content-Security-Policy', 'sandbox')
  if (obj.range) {
    const r = obj.range
    headers.set('Content-Range', `bytes ${r.offset}-${r.offset + r.length - 1}/${obj.size}`)
    headers.set('Content-Length', String(r.length))
    return new Response(obj.body, { status: 206, headers })
  }
  headers.set('Content-Length', String(obj.size))
  return new Response(obj.body, { headers })
}

export async function serveFile(c: Context<AppEnv>): Promise<Response> {
  const hash = c.req.param('hash') ?? ''
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new HttpError(404, 'Not found')
  const allowed = await access(c, hash)
  if (!allowed) throw new HttpError(404, 'Not found')
  const who = allowed.who

  const obj = await read(c, FILE_PREFIX + hash)
  if (!obj) throw new HttpError(404, 'Not found')
  if (obj instanceof Response) return obj
  if (allowed.who === 'public') countFetch(c, allowed.version)

  return respond(
    obj,
    obj.contentType || 'application/octet-stream',
    decodeURIComponent(c.req.param('name') ?? 'manuscript'),
    // Content-addressed: the bytes behind a hash never change, so a public file can be cached
    // for good. A withdrawal stops /files serving it, but copies already cached stay — the
    // same as a downloaded PDF.
    who === 'public' ? 'public, max-age=31536000, immutable' : 'private, max-age=300',
  )
}

// --- Copies of OSF manuscripts ---------------------------------------------

export function osfCopyUrl(versionId: string, revision: number, fileName: string | null): string {
  return `/files/osf/${versionId}/${revision}/${encodeURIComponent(fileName ?? 'manuscript')}`
}

/** A copied revision, with the states of the version and preprint it belongs to. */
export interface CopyRow {
  r2Key: string
  fileName: string | null
  contentType: string | null
  versionState: string
  preprintState: string
  /** The preprint was withdrawn with its files removed. */
  filesRemoved: number | boolean
}

/**
 * The rule `access` applies to uploads: anyone when the version and its preprint are posted or
 * withdrawn, admins only once the files are removed, nobody when there is no copy or no such
 * version.
 */
export function copyAccess(
  row: CopyRow | null,
  role: Role | undefined,
): 'public' | 'private' | null {
  if (!row) return null
  if (row.filesRemoved) return isAdmin(role) ? 'private' : null
  const shown = ['published', 'withdrawn']
  if (shown.includes(row.versionState) && shown.includes(row.preprintState)) return 'public'
  return isModerator(role) ? 'private' : null
}

export async function serveOsfCopy(c: Context<AppEnv>): Promise<Response> {
  const version = c.req.param('version') ?? ''
  const rev = c.req.param('rev') ?? ''
  if (!/^[0-9a-z]+_v\d+$/.test(version) || !/^\d+$/.test(rev)) {
    throw new HttpError(404, 'Not found')
  }
  const row = await c.env.DB.prepare(
    `SELECT f.r2_key AS r2Key, f.file_name AS fileName, f.content_type AS contentType,
       v.state AS versionState, p.state AS preprintState, p.removed_at IS NOT NULL AS filesRemoved
     FROM osf_files f
     JOIN preprint_versions v ON v.preprint_id = f.preprint_id AND v.osf_id = f.osf_version_id
     JOIN preprints p ON p.id = v.preprint_id
     WHERE f.id = ? AND +f.status = 'done' AND f.r2_key IS NOT NULL`,
  )
    .bind(`${version}/${rev}`)
    .first<CopyRow>()
  const who = copyAccess(row, c.get('user')?.role)
  if (!row || !who) throw new HttpError(404, 'Not found')

  const obj = await read(c, row.r2Key)
  if (!obj) throw new HttpError(404, 'Not found')
  if (obj instanceof Response) return obj
  const v = splitOsfVersionId(version)
  if (who === 'public' && v) countFetch(c, v)

  return respond(
    obj,
    row.contentType ?? (obj.contentType || 'application/octet-stream'),
    row.fileName ?? 'manuscript',
    // A revision's bytes never change, but a withdrawal has to stop public reads and these
    // responses aren't purged when it happens: a day, not for good.
    who === 'public' ? 'public, max-age=86400' : 'private, max-age=300',
  )
}
