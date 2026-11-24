/**
 * Uploaded files: manuscripts, in R2 at `files/<sha256>`, served at `/files/<hash>/<name>`.
 * Imported OSF manuscripts, copied by `mirror.ts` to `osf/<OSF version id>/r<revision>`, are
 * served at `/files/osf/<version id>/<revision>/<name>` under the same rules.
 *
 * Who may read one:
 *  - a file of a published version: anyone;
 *  - a file of a withdrawn version: moderators only. The files are kept, not deleted; the
 *    public sees the page with its withdrawal banner, staff can still read what was withdrawn
 *    (crum W6);
 *  - a file of a removed preprint (a takedown, #82): admins only, until an admin purges it;
 *  - a submission's file: its submitter and moderators.
 * Everyone else gets 404, so a private file's existence isn't confirmed.
 */
import type { Context } from 'hono'

import { isAdmin, isModerator, type Role } from '~/shared/roles'

import type { AppEnv, WorkerEnv } from './env'
import { HttpError } from './http'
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
    await env.FILES.put(FILE_PREFIX + hash, bytes, { httpMetadata: { contentType: mimeType } })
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
     WHERE v.file_hash = ? AND v.state = 'published' AND p.state = 'published'
     ORDER BY v.version DESC LIMIT 1`,
  )
    .bind(hash)
    .first<PublishedVersion>()
  if (published) return { who: 'public', version: published }
  if (!user) return null
  if (isAdmin(user.role)) return { who: 'private' }
  // A removed preprint's files are for admins only, its own submitter included (#82).
  const removed = await c.env.DB.prepare(
    `SELECT 1 FROM preprint_versions v CROSS JOIN preprints p ON p.id = v.preprint_id
     WHERE v.file_hash = ? AND p.state = 'removed' LIMIT 1`,
  )
    .bind(hash)
    .first()
  if (removed) return null
  if (isModerator(user.role)) return { who: 'private' }
  const own = await c.env.DB.prepare(
    'SELECT 1 FROM submissions WHERE file_hash = ? AND submitter_id = ? LIMIT 1',
  )
    .bind(hash, user.id)
    .first()
  return own ? { who: 'private' } : null
}

/** Count a public file request as a download, or a read when the page's viewer asked. */
function countFetch(c: Context<AppEnv>, v: PublishedVersion): void {
  if (!countsAsFetch(c.req.method, c.req.header('Range'))) return
  recordUsage(c, { ...v, kind: c.req.query('read') === '1' ? 'read' : 'download' })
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

/** Stream an R2 object, honouring Range, with the type and caching the caller decides. */
function respond(
  obj: R2ObjectBody,
  ranged: boolean,
  type: string,
  name: string,
  cacheControl: string,
): Response {
  const headers = new Headers({
    'Content-Type': type,
    'Content-Disposition': disposition(type, name),
    'Accept-Ranges': 'bytes',
    ETag: obj.httpEtag,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
  })
  // A file that isn't shown in place (HTML among them) runs no script even if opened.
  if (!INLINE_TYPES.test(type)) headers.set('Content-Security-Policy', 'sandbox')
  if (ranged && obj.range) {
    const r = obj.range as { offset: number; length: number }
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

  const range = c.req.header('Range')
  const obj = await c.env.FILES.get(FILE_PREFIX + hash, range ? { range: c.req.raw.headers } : {})
  if (!obj) throw new HttpError(404, 'Not found')
  if (allowed.who === 'public') countFetch(c, allowed.version)

  return respond(
    obj,
    !!range,
    obj.httpMetadata?.contentType ?? 'application/octet-stream',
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
}

/**
 * The rule `access` applies to uploads: anyone when the version and its preprint are
 * published, moderators only once withdrawn, admins only once removed, nobody when there is no
 * copy or no such version.
 */
export function copyAccess(
  row: CopyRow | null,
  role: Role | undefined,
): 'public' | 'private' | null {
  if (!row) return null
  if (row.versionState === 'published' && row.preprintState === 'published') return 'public'
  if (row.preprintState === 'removed') return isAdmin(role) ? 'private' : null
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
       v.state AS versionState, p.state AS preprintState
     FROM osf_files f
     JOIN preprint_versions v ON v.preprint_id = f.preprint_id AND v.osf_id = f.osf_version_id
     JOIN preprints p ON p.id = v.preprint_id
     WHERE f.id = ? AND +f.status = 'done' AND f.r2_key IS NOT NULL`,
  )
    .bind(`${version}/${rev}`)
    .first<CopyRow>()
  const who = copyAccess(row, c.get('user')?.role)
  if (!row || !who) throw new HttpError(404, 'Not found')

  const range = c.req.header('Range')
  const obj = await c.env.FILES.get(row.r2Key, range ? { range: c.req.raw.headers } : {})
  if (!obj) throw new HttpError(404, 'Not found')
  const v = splitOsfVersionId(version)
  if (who === 'public' && v) countFetch(c, v)

  return respond(
    obj,
    !!range,
    row.contentType ?? obj.httpMetadata?.contentType ?? 'application/octet-stream',
    row.fileName ?? 'manuscript',
    // A revision's bytes never change, but a withdrawal has to stop public reads and these
    // responses aren't purged when it happens: a day, not for good.
    who === 'public' ? 'public, max-age=86400' : 'private, max-age=300',
  )
}
