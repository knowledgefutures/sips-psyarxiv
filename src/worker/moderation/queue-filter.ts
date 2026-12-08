import * as schema from '~/db/schema'

/**
 * The submissions list's filter and order, from its query parameters (`/api/moderation/queue`).
 * The review screen gets the same parameters, so its previous and next, and where a decision
 * goes on to, follow the list the moderator came from: a tab, a search, a sort.
 */
import { HttpError } from '../http'
import { containsPattern } from '../like'

export interface QueueFilter {
  /** SQL conditions on `submissions s`, joined with AND. */
  where: string[]
  binds: unknown[]
  /** ORDER BY on `s`, with `author_count` available as a column. */
  order: string
}

/** The number of authors, for the author-count sorts. */
export const AUTHOR_COUNT_SQL =
  '(SELECT count(*) FROM submission_authors a WHERE a.submission_id = s.id)'

export function queueFilter(q: (k: string) => string | undefined): QueueFilter {
  // `state=revisions`: the submissions back with their authors, revisions requested.
  // `state=appeals`: rejections the authors have appealed, OSF's history included.
  const appeals = q('state') === 'appeals'
  const state = q('state') === 'revisions' ? 'revisions_requested' : 'pending'
  const where = appeals
    ? ["s.appeal_state = 'requested'", "s.state = 'rejected'"]
    : [`s.state = '${state}'`, "s.source = 'native'"]
  const binds: unknown[] = []
  if (q('flagged')) {
    where.push(
      'EXISTS (SELECT 1 FROM submission_flags f WHERE f.submission_id = s.id AND f.resolved_at IS NULL)',
    )
  }
  const flag = q('flag')
  if (flag) {
    if (!schema.FLAG_KINDS.includes(flag as schema.FlagKind))
      throw new HttpError(400, 'Unknown flag')
    where.push(
      'EXISTS (SELECT 1 FROM submission_flags f WHERE f.submission_id = s.id AND f.kind = ? AND f.resolved_at IS NULL)',
    )
    binds.push(flag)
  }
  if (q('unflagged')) {
    where.push(
      'NOT EXISTS (SELECT 1 FROM submission_flags f WHERE f.submission_id = s.id AND f.resolved_at IS NULL)',
    )
  }
  const language = q('language')
  if (language === 'non-en') where.push("s.language != 'en'")
  else if (language) {
    where.push('s.language = ?')
    binds.push(language)
  }
  const submitter = q('submitter')
  if (submitter) {
    where.push('s.submitter_id = ?')
    binds.push(submitter)
  }
  const authors = q('authors')
  if (authors === 'solo') where.push(`${AUTHOR_COUNT_SQL} = 1`)
  if (authors === 'multi') where.push(`${AUTHOR_COUNT_SQL} > 1`)
  const type = q('type')
  if (type === 'version') where.push('s.preprint_id IS NOT NULL')
  if (type === 'new') where.push('s.preprint_id IS NULL')
  const text = q('q')
  if (text) {
    where.push(
      `(s.title LIKE ? OR EXISTS (SELECT 1 FROM submission_authors a WHERE a.submission_id = s.id AND a.name LIKE ?))`,
    )
    binds.push(containsPattern(text), containsPattern(text))
  }
  const order = appeals
    ? 's.appeal_at ASC'
    : ({
        newest: 's.submitted_at DESC',
        authors_asc: 'author_count ASC, s.submitted_at',
        authors_desc: 'author_count DESC, s.submitted_at',
      }[q('sort') ?? ''] ?? 's.submitted_at ASC')
  return { where, binds, order }
}

/**
 * The list's ids in order, with `includeId` kept in its place even when it no longer matches
 * (just decided, or flagged since), so the ones before and after it can be found.
 */
export function queueIdsQuery(
  db: D1Database,
  filter: QueueFilter,
  includeId: string,
): D1PreparedStatement {
  const where = filter.where.join(' AND ')
  return db
    .prepare(
      `SELECT s.id, s.claimed_by AS claimedBy, s.claimed_at AS claimedAt,
         ${AUTHOR_COUNT_SQL} AS author_count, (${where}) AS inList
       FROM submissions s
       WHERE (${where}) OR s.id = ?
       ORDER BY ${filter.order}, s.id`,
    )
    .bind(...filter.binds, ...filter.binds, includeId)
}

/** A filter from a request's query string, or from a `URLSearchParams`. */
export function queueFilterFrom(params: URLSearchParams | Record<string, string | undefined>) {
  const get =
    params instanceof URLSearchParams
      ? (k: string) => params.get(k)?.trim() || undefined
      : (k: string) => params[k]?.trim() || undefined
  return queueFilter(get)
}

/**
 * Where to go after `currentId`: the next one in the list that nobody else is working on,
 * going round to the top; failing that, the next one at all. Null when the list holds nothing
 * else.
 */
export function nextInQueue(
  rows: { id: string; claimedBy: string | null; claimedAt: string | null }[],
  currentId: string | null,
  viewerId: string,
  claimIsLive: (at: string | null) => boolean,
): string | null {
  const at = currentId ? rows.findIndex((r) => r.id === currentId) : -1
  const order = [...rows.slice(at + 1), ...rows.slice(0, Math.max(at, 0))].filter(
    (r) => r.id !== currentId,
  )
  const free = order.find(
    (r) => !r.claimedBy || r.claimedBy === viewerId || !claimIsLive(r.claimedAt),
  )
  return free?.id ?? order[0]?.id ?? null
}
