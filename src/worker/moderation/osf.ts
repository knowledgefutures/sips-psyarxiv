/**
 * A person's PsyArXiv history on OSF, from the import (tools/osf/build.mjs): when their OSF
 * account was made, whether OSF verified their ORCID, what they submitted and what happened to
 * it. This is the trust signal moderators said they were about to lose (findings §1.2), carried
 * over: a native submitter is matched to their OSF self by ORCID.
 *
 * OSF people are `people` rows with ids `osf:<guid>`. Their rejected and pending submissions
 * are `submissions` with `source = 'osf'` (`OSF_HISTORY`); their withdrawal requests are
 * `withdrawal_requests` with `source = 'osf'`.
 */
import type { WorkerEnv } from '../env'

export interface OsfHistoryItem {
  kind: 'rejected' | 'pending' | 'withdrawn' | 'published'
  id: string
  title: string
  date: string | null
  /** Moderation link for the item: a history submission or a preprint's moderation page. */
  link: string
  /** The moderator's message on a rejection; the public reason on a withdrawal. */
  message: string | null
}

export interface OsfHistory {
  personId: string
  name: string
  profileUrl: string
  /**
   * How this person was found: they are the OSF submitter, the submitter linked this OSF account
   * to theirs, or their ORCID matched.
   */
  matchedBy: 'osf-submitter' | 'linked' | 'orcid'
  accountCreatedAt: string | null
  orcid: string | null
  orcidVerified: boolean
  affiliation: string | null
  /** Preprints they submitted on OSF, by state. */
  submitted: { published: number; withdrawn: number }
  /** Published preprints they are an author of (submitted by anyone). */
  authored: number
  /**
   * Rejected OSF submissions they submitted or are an author of. OSF recorded the submitter for
   * only some rejected versions, so authorship counts too.
   */
  rejected: number
  pendingOnOsf: number
  withdrawalRequests: { approved: number; declined: number; pending: number }
  recent: OsfHistoryItem[]
}

/** The OSF person behind an ORCID, preferring one OSF verified, then the oldest account. */
/**
 * The OSF person an account here has linked: by signing in with OSF (`users.osf_guid`), or a
 * claim at sign-in through a verified ORCID or by an admin (`people.user_id`).
 */
export async function osfPersonForUser(env: WorkerEnv, userId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT 'osf:' || osf_guid AS id FROM users WHERE id = ?1 AND osf_guid IS NOT NULL
     UNION ALL
     SELECT id FROM (SELECT id FROM people WHERE user_id = ?1 AND id LIKE 'osf:%' ORDER BY id)
     LIMIT 1`,
  )
    .bind(userId)
    .first<{ id: string }>()
  return row?.id ?? null
}

export async function osfPersonForOrcid(env: WorkerEnv, orcid: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT id FROM people WHERE orcid = ? AND id LIKE 'osf:%'
     ORDER BY orcid_verified DESC, osf_created_at IS NULL, osf_created_at LIMIT 1`,
  )
    .bind(orcid)
    .first<{ id: string }>()
  return row?.id ?? null
}

/**
 * OSF's moderation history, as `s`: its rejected and pending versions. Accepted OSF versions are
 * submissions too (their own metadata, tools/osf/build.mjs), but no decision of OSF's moderators
 * made them here, so they are left out of every count, queue and trust signal.
 */
export const OSF_HISTORY = "s.source = 'osf' AND s.state != 'accepted'"

/**
 * The OSF submissions a person submitted or is an author of, as `s`. Starts from the two indexed
 * lookups and joins only those rows (CROSS JOIN pins the order): `submitter_id = ? OR EXISTS
 * (author row)` read every OSF submission instead.
 */
const OSF_SUBMISSIONS_OF = `(SELECT id FROM submissions WHERE source = 'osf' AND submitter_id = ?1
    UNION SELECT submission_id FROM submission_authors WHERE person_id = ?1) x
  CROSS JOIN submissions s ON s.id = x.id`

export async function osfHistory(
  env: WorkerEnv,
  personId: string,
  matchedBy: OsfHistory['matchedBy'],
): Promise<OsfHistory | null> {
  const [personR, submitted, authored, subs, requests, recentRejected, recentPreprints] =
    await env.DB.batch([
      env.DB.prepare(
        'SELECT id, name, orcid, orcid_verified, osf_created_at, affiliation FROM people WHERE id = ?',
      ).bind(personId),
      env.DB.prepare(
        `SELECT state, count(*) AS n FROM preprints WHERE osf_submitter_id = ? GROUP BY state`,
      ).bind(personId),
      env.DB.prepare(
        `SELECT count(*) AS n FROM preprint_authors pa JOIN preprints p ON p.id = pa.preprint_id
         WHERE pa.person_id = ? AND p.state = 'published'`,
      ).bind(personId),
      env.DB.prepare(
        `SELECT s.state, count(*) AS n FROM ${OSF_SUBMISSIONS_OF}
         WHERE ${OSF_HISTORY} GROUP BY s.state`,
      ).bind(personId),
      env.DB.prepare(
        `SELECT state, count(*) AS n FROM withdrawal_requests
         WHERE source = 'osf' AND requester_id = ? GROUP BY state`,
      ).bind(personId),
      env.DB.prepare(
        `SELECT s.id, s.title, s.state, coalesce(s.decided_at, s.submitted_at) AS date,
           (SELECT e.public_message FROM events e WHERE e.entity_type = 'submission'
              AND e.entity_id = s.id AND e.kind = 'osf_reject' ORDER BY e.created_at DESC LIMIT 1) AS message
         FROM ${OSF_SUBMISSIONS_OF} WHERE ${OSF_HISTORY}
         ORDER BY date DESC LIMIT 6`,
      ).bind(personId),
      env.DB.prepare(
        `SELECT id, title, state, coalesce(withdrawn_at, version_posted_at) AS date,
           withdrawal_reason AS message
         FROM preprints WHERE osf_submitter_id = ? ORDER BY date DESC LIMIT 6`,
      ).bind(personId),
    ])
  const person = personR!.results[0] as
    | {
        id: string
        name: string
        orcid: string | null
        orcid_verified: number
        osf_created_at: string | null
        affiliation: string | null
      }
    | undefined
  if (!person) return null

  const byState = (r: D1Result) =>
    Object.fromEntries((r.results as { state: string; n: number }[]).map((x) => [x.state, x.n]))
  const sub = byState(submitted!)
  const s = byState(subs!)
  const w = byState(requests!)

  const recent: OsfHistoryItem[] = [
    ...(
      recentRejected!.results as {
        id: string
        title: string
        state: string
        date: string | null
        message: string | null
      }[]
    ).map((r) => ({
      kind: (r.state === 'pending' ? 'pending' : 'rejected') as OsfHistoryItem['kind'],
      id: r.id,
      title: r.title || '(untitled)',
      date: r.date,
      link: `/staff/decisions/${r.id}`,
      message: r.message,
    })),
    ...(
      recentPreprints!.results as {
        id: string
        title: string
        state: string
        date: string | null
        message: string | null
      }[]
    ).map((r) => ({
      kind: (r.state === 'withdrawn' ? 'withdrawn' : 'published') as OsfHistoryItem['kind'],
      id: r.id,
      title: r.title,
      date: r.date,
      link: `/staff/preprints/${r.id}`,
      message: r.state === 'withdrawn' ? r.message : null,
    })),
  ]
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, 8)

  return {
    personId,
    name: person.name,
    profileUrl: `https://osf.io/${personId.replace(/^osf:/, '')}/`,
    matchedBy,
    accountCreatedAt: person.osf_created_at,
    orcid: person.orcid,
    orcidVerified: !!person.orcid_verified,
    affiliation: person.affiliation,
    submitted: { published: sub['published'] ?? 0, withdrawn: sub['withdrawn'] ?? 0 },
    authored: (authored!.results[0] as { n: number } | undefined)?.n ?? 0,
    rejected: s['rejected'] ?? 0,
    pendingOnOsf: s['pending'] ?? 0,
    withdrawalRequests: {
      approved: w['approved'] ?? 0,
      declined: w['declined'] ?? 0,
      pending: w['pending'] ?? 0,
    },
    recent,
  }
}

/** SQL for an actor's display name: an account here, else an OSF person. */
export const ACTOR_NAME = 'coalesce(u.name, pe.name)'
export const ACTOR_JOINS =
  'LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN people pe ON pe.id = e.actor_id'

/**
 * SQL for an OSF history submission's submitter: the recorded one, else its first author (OSF
 * logged a submitter for only some rejected versions). `s` is the submissions alias.
 */
export const OSF_SUBMITTER = `coalesce(nullif(s.submitter_id, 'osf:unknown'),
  (SELECT a.person_id FROM submission_authors a WHERE a.submission_id = s.id ORDER BY a.position LIMIT 1))`
