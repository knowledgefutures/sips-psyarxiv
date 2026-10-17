/**
 * Uploaded files: manuscripts, in R2 at `files/<sha256>`, served at `/files/<hash>/<name>`.
 *
 * Who may read one:
 *  - a file of a published version: anyone;
 *  - a file of a withdrawn version: moderators only — the public sees a tombstone, staff can
 *    still read what was withdrawn (crum W6);
 *  - a submission's file: its submitter and moderators.
 * Everyone else gets 404, so a private file's existence isn't confirmed.
 */
import type { Context } from 'hono'

import { isModerator } from '~/shared/roles'

import type { AppEnv, WorkerEnv } from './env'
import { HttpError } from './http'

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

/** `public` when anyone may read it (a published version), `private` for the few who may. */
async function access(c: Context<AppEnv>, hash: string): Promise<'public' | 'private' | null> {
  const user = c.get('user')
  const published = await c.env.DB.prepare(
    `SELECT 1 FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
     WHERE v.file_hash = ? AND v.state = 'published' AND p.state = 'published' LIMIT 1`,
  )
    .bind(hash)
    .first()
  if (published) return 'public'
  if (!user) return null
  if (isModerator(user.role)) return 'private'
  const own = await c.env.DB.prepare(
    'SELECT 1 FROM submissions WHERE file_hash = ? AND submitter_id = ? LIMIT 1',
  )
    .bind(hash, user.id)
    .first()
  return own ? 'private' : null
}

export async function serveFile(c: Context<AppEnv>): Promise<Response> {
  const hash = c.req.param('hash') ?? ''
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new HttpError(404, 'Not found')
  const who = await access(c, hash)
  if (!who) throw new HttpError(404, 'Not found')

  const range = c.req.header('Range')
  const obj = await c.env.FILES.get(FILE_PREFIX + hash, range ? { range: c.req.raw.headers } : {})
  if (!obj) throw new HttpError(404, 'Not found')

  const type = obj.httpMetadata?.contentType ?? 'application/octet-stream'
  const name = decodeURIComponent(c.req.param('name') ?? 'manuscript')
  const headers = new Headers({
    'Content-Type': type,
    'Content-Disposition': `${INLINE_TYPES.test(type) ? 'inline' : 'attachment'}; filename="${name.replace(/"/g, '')}"`,
    'Accept-Ranges': 'bytes',
    ETag: obj.httpEtag,
    'X-Content-Type-Options': 'nosniff',
    // Content-addressed: the bytes behind a hash never change, so a public file can be cached
    // for good. A withdrawal stops /files serving it, but copies already cached stay — the
    // same as a downloaded PDF.
    'Cache-Control':
      who === 'public' ? 'public, max-age=31536000, immutable' : 'private, max-age=300',
  })
  if (range && 'range' in obj && obj.range) {
    const r = obj.range as { offset: number; length: number }
    headers.set('Content-Range', `bytes ${r.offset}-${r.offset + r.length - 1}/${obj.size}`)
    headers.set('Content-Length', String(r.length))
    return new Response(obj.body, { status: 206, headers })
  }
  headers.set('Content-Length', String(obj.size))
  return new Response(obj.body, { headers })
}
