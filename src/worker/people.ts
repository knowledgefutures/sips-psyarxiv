/**
 * Staff → People: everyone with an account here (anyone who has signed in, plus people an admin
 * added who haven't yet), filtered, and the same list as a CSV for admins to mail from their own
 * tools.
 */
import * as schema from '~/db/schema'

import { containsPattern } from './like'

export interface PeopleFilter {
  q?: string | undefined
  role?: string | undefined
}

export interface PersonRow {
  id: string
  email: string
  name: string
  role: string
  status: string
  orcid: string | null
  languages: string
  lastSeenAt: string | null
  createdAt: string
  betaTester: number
  submissions: number
  decisions: number
}

function whereOf(f: PeopleFilter): { sql: string; binds: unknown[] } {
  const where: string[] = []
  const binds: unknown[] = []
  const q = f.q?.trim()
  if (q) {
    where.push('(u.email LIKE ? OR u.name LIKE ?)')
    binds.push(containsPattern(q), containsPattern(q))
  }
  if (f.role === 'beta') where.push('u.beta_tester = 1')
  else if (f.role && schema.ROLES.includes(f.role as schema.Role)) {
    where.push('u.role = ?')
    binds.push(f.role)
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', binds }
}

/** The matching people, staff first, and counts: all matching, and of those, signed in. */
export async function listPeople(
  db: D1Database,
  f: PeopleFilter,
  limit: number,
): Promise<{ total: number; signedIn: number; rows: PersonRow[] }> {
  const { sql, binds } = whereOf(f)
  const counts = await db
    .prepare(`SELECT count(*) AS n, count(u.last_seen_at) AS seen FROM users u ${sql}`)
    .bind(...binds)
    .first<{ n: number; seen: number }>()
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.status, u.orcid, u.languages,
         u.last_seen_at AS lastSeenAt, u.created_at AS createdAt, u.beta_tester AS betaTester,
         (SELECT count(*) FROM submissions s WHERE s.submitter_id = u.id AND s.state != 'draft') AS submissions,
         (SELECT count(*) FROM events e WHERE e.actor_id = u.id
            AND e.kind IN ('accept','request_revisions','reject','decline')) AS decisions
       FROM users u ${sql}
       ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, u.name
       LIMIT ?`,
    )
    .bind(...binds, limit)
    .all<PersonRow>()
  return { total: counts?.n ?? results.length, signedIn: counts?.seen ?? 0, rows: results }
}

/**
 * One CSV cell. A cell a spreadsheet would read as a formula (starting =, +, -, @, tab or carriage
 * return) gets a leading apostrophe, so opening the file can't run anything a person typed as
 * their name.
 */
export function safeCsvCell(v: string | number | null | undefined): string {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const CSV_COLUMNS = [
  'name',
  'email',
  'role',
  'status',
  'orcid',
  'joined',
  'last_seen',
  'submissions',
] as const

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '')

export function peopleCsv(rows: PersonRow[]): string {
  const out = [CSV_COLUMNS.join(',')]
  for (const r of rows) {
    out.push(
      [
        r.name,
        r.email,
        r.role,
        r.status,
        r.orcid,
        day(r.createdAt),
        day(r.lastSeenAt),
        r.submissions,
      ]
        .map(safeCsvCell)
        .join(','),
    )
  }
  return `${out.join('\r\n')}\r\n`
}
