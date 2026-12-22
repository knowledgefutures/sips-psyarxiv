import { msSince } from '~/shared/sql-time'
/**
 * Everything the review screen needs about one submission, in one response: the metadata to
 * compare with the manuscript, the trust signals, the version diff, the record of what earlier
 * moderators did, and the soft lock.
 *
 * Trust signals are the ones the team's moderators use by hand today and are about to lose with
 * OSF: how old the submitter's account is, whether their ORCID has works and in
 * what, their history here, other things they have in the queue right now (a batch is often
 * spam), and solo authorship.
 */
import { readSupplements } from '~/shared/supplements'

import { db } from '../db'
import type { WorkerEnv } from '../env'
import { HttpError } from '../http'
import { declarationRecord } from '../submissions/declarations'
import { contentKey } from './content-key'
import { orcidRecord, type OrcidRecord } from './orcid'
import {
  ACTOR_JOINS,
  ACTOR_NAME,
  osfHistory,
  osfPersonForOrcid,
  osfPersonForUser,
  type OsfHistory,
} from './osf'
import { queueFilter, queueIdsQuery, type QueueFilter } from './queue-filter'

export const CLAIM_MINUTES = 30

const parseList = (s: string | null): string[] => {
  try {
    const v = JSON.parse(s ?? '[]')
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

export interface SubmissionRow {
  id: string
  preprint_id: string | null
  version: number | null
  submitter_id: string
  state: string
  title: string
  abstract: string
  license_id: string | null
  has_coi: number | null
  coi_statement: string | null
  data_status: string | null
  data_links: string
  prereg_status: string | null
  prereg_links: string
  materials_status: string | null
  materials_links: string
  supplement_links: string | null
  tags: string
  language: string
  publication_doi: string | null
  file_hash: string | null
  file_name: string | null
  file_size: number | null
  file_mime: string | null
  change_note: string | null
  submitted_at: string | null
  declaration_set_id: string | null
  declared_at: string | null
  decided_at: string | null
  decided_by: string | null
  claimed_by: string | null
  claimed_at: string | null
  /** `osf` — imported history, decided on OSF; read-only here. */
  source: 'native' | 'osf'
  osf_id: string | null
  /** An author's appeal of this rejection (submissions/appeal.ts). */
  appeal_state: 'requested' | 'denied' | 'granted' | null
  appeal_at: string | null
  created_at: string
  updated_at: string
}

export async function loadSubmission(env: WorkerEnv, id: string): Promise<SubmissionRow> {
  const sub = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?')
    .bind(id)
    .first<SubmissionRow>()
  if (!sub || sub.state === 'draft') throw new HttpError(404, 'No such submission')
  return sub
}

export function claimIsLive(claimedAt: string | null): boolean {
  if (!claimedAt) return false
  return msSince(claimedAt) < CLAIM_MINUTES * 60 * 1000
}

export interface AuthorOut {
  id: string
  position: number
  name: string
  email: string | null
  orcid: string | null
  affiliation: string | null
  userId: string | null
  /** Public PsyArXiv preprints carrying this ORCID (imported and native). */
  catalogPreprints: number
  /**
   * The name on the account that claimed this row, when it differs from the name typed here
   *: names stay editable, and moderators see the difference.
   */
  accountName: string | null
}

function nameKey(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
}

/**
 * Whether an author's name differs from their account's in a way worth a moderator's look. The
 * same family name with the same first initial isn't ("Jane A. Smith", "J. Smith", "Jane Smith").
 */
export function namesDiffer(typed: string, account: string): boolean {
  const a = nameKey(typed)
  const b = nameKey(account)
  if (!a.length || !b.length) return false
  if (a.join(' ') === b.join(' ')) return false
  return !(a.at(-1) === b.at(-1) && a[0]![0] === b[0]![0])
}

/**
 * Four round trips to D1 at most: the submission; one batch of everything keyed by it; then the
 * catalog counts by ORCID, the submitter's ORCID record and their OSF history side by side.
 * `waitUntil` lets a stale ORCID record be refreshed after the response.
 */
export async function reviewPayload(
  env: WorkerEnv,
  id: string,
  viewerId: string,
  waitUntil?: (p: Promise<unknown>) => void,
  /** The list the moderator came from, for previous and next: the whole queue by default. */
  list: QueueFilter = queueFilter(() => undefined),
) {
  const sub = await loadSubmission(env, id)
  const d = db({ env })
  // An OSF history submission's submitter is an OSF person, not an account here. OSF recorded
  // the submitter for only some rejected versions; otherwise it is the first author.
  const osfPersonSql = `SELECT id, name, orcid, affiliation, osf_created_at FROM people
    WHERE id = coalesce(nullif(?1, 'osf:unknown'),
      (SELECT person_id FROM submission_authors WHERE submission_id = ?2 ORDER BY position LIMIT 1))`

  const [
    authorsR,
    subjectsR,
    submitterR,
    licenseR,
    eventsR,
    flagsR,
    historyR,
    otherR,
    withdrawnR,
    claimR,
    modsR,
    neighboursR,
    osfPersonR,
    preprintR,
    preprintAuthorsR,
    declinesR,
    earlierR,
  ] = await env.DB.batch([
    env.DB.prepare(
      'SELECT * FROM submission_authors WHERE submission_id = ? ORDER BY position',
    ).bind(id),
    env.DB.prepare(
      `SELECT s.id, s.name, s.parent_id AS parentId, p.name AS parentName FROM submission_subjects ss
         JOIN subjects s ON s.id = ss.subject_id LEFT JOIN subjects p ON p.id = s.parent_id
         WHERE ss.submission_id = ? ORDER BY s.depth, s.name`,
    ).bind(id),
    env.DB.prepare(
      'SELECT id, name, email, orcid, affiliation, created_at AS createdAt, status FROM users WHERE id = ?',
    ).bind(sub.submitter_id),
    env.DB.prepare('SELECT id, name, short_name AS shortName, url FROM licenses WHERE id = ?').bind(
      sub.license_id ?? '',
    ),
    env.DB.prepare(
      `SELECT e.*, ${ACTOR_NAME} AS actor_name, u.role AS actor_role FROM events e
         ${ACTOR_JOINS}
         WHERE e.entity_type = 'submission' AND e.entity_id = ? ORDER BY e.created_at, e.rowid`,
    ).bind(id),
    env.DB.prepare(
      `SELECT f.id, f.kind, f.value, f.note, f.created_at AS createdAt, u.name AS createdByName
         FROM submission_flags f LEFT JOIN users u ON u.id = f.created_by
         WHERE f.submission_id = ? AND f.resolved_at IS NULL ORDER BY f.created_at`,
    ).bind(id),
    env.DB.prepare(
      `SELECT state, count(*) AS n FROM submissions WHERE submitter_id = ? AND id != ?
           AND state != 'draft' AND source = 'native' GROUP BY state`,
    ).bind(sub.submitter_id, id),
    env.DB.prepare(
      `SELECT id, title, submitted_at AS submittedAt FROM submissions
         WHERE submitter_id = ? AND id != ? AND state = 'pending' AND source = ?
         ORDER BY submitted_at`,
    ).bind(sub.submitter_id, id, sub.source),
    env.DB.prepare(
      `SELECT count(*) AS n FROM preprints WHERE submitter_id = ? AND state = 'withdrawn'`,
    ).bind(sub.submitter_id),
    env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(sub.claimed_by ?? ''),
    env.DB.prepare(
      `SELECT id, name, languages FROM users WHERE role IN ('moderator', 'admin')
           AND status = 'active' AND languages != '[]'`,
    ),
    queueIdsQuery(env.DB, list, id),
    env.DB.prepare(osfPersonSql).bind(sub.source === 'osf' ? sub.submitter_id : '', id),
    env.DB.prepare(
      'SELECT id, title, abstract, current_version, state FROM preprints WHERE id = ?',
    ).bind(sub.preprint_id ?? ''),
    env.DB.prepare(
      `SELECT pe.name FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
       WHERE pa.preprint_id = ? ORDER BY pa.position`,
    ).bind(sub.preprint_id ?? ''),
    // Declined earlier, "no resubmission": nothing stops a new submission
    // of the same work, so the moderator sees each one and judges whether this is it.
    env.DB.prepare(
      `SELECT id, title, decided_at AS decidedAt FROM submissions
         WHERE submitter_id = ? AND id != ? AND state = 'declined' AND source = 'native'
         ORDER BY decided_at DESC LIMIT 10`,
    ).bind(sub.submitter_id, id),
    // The decisions on this preprint's other versions, here and on OSF, for a new version: the
    // same events Decisions lists for the preprint's id.
    env.DB.prepare(
      `SELECT e.id, e.entity_type AS entityType, e.entity_id AS entityId, e.to_state AS toState,
         e.created_at AS at, e.public_message AS message,
         json_extract(e.data, '$.source') = 'osf' OR s.source = 'osf' AS fromOsf,
         coalesce(json_extract(e.data, '$.version'), s.version) AS version,
         ${ACTOR_NAME} AS moderatorName, e.superseded_by IS NOT NULL AS replaced
       FROM events e
       LEFT JOIN submissions s ON e.entity_type = 'submission' AND s.id = e.entity_id
       ${ACTOR_JOINS}
       WHERE ((e.entity_type = 'preprint' AND e.entity_id = ?1)
           OR (e.entity_type = 'submission' AND e.entity_id IN (
             SELECT id FROM submissions WHERE preprint_id = ?1 AND id != ?2)))
         AND e.to_state IN ('accepted', 'rejected', 'declined', 'revisions_requested', 'withdrawn')
         AND e.kind != 'osf_edit_comment'
       ORDER BY e.created_at`,
    ).bind(sub.preprint_id ?? '', id),
  ])

  const authorRows = authorsR!.results as {
    id: string
    position: number
    name: string
    email: string | null
    orcid: string | null
    affiliation: string | null
    user_id: string | null
  }[]
  const orcids = authorRows.map((a) => a.orcid).filter((o): o is string => !!o)
  // From the ORCIDs to their author rows (CROSS JOIN pins the order): left to the planner, a
  // database without statistics started from every published preprint.
  const catalogCounts = async () => {
    const counts = new Map<string, number>()
    if (!orcids.length) return counts
    const { results } = await env.DB.prepare(
      `SELECT pe.orcid, count(DISTINCT pa.preprint_id) AS n FROM json_each(?) j
       CROSS JOIN people pe ON pe.orcid = j.value
       CROSS JOIN preprint_authors pa ON pa.person_id = pe.id
       JOIN preprints p ON p.id = pa.preprint_id AND p.state = 'published'
       GROUP BY pe.orcid`,
    )
      .bind(JSON.stringify(orcids))
      .all<{ orcid: string; n: number }>()
    for (const r of results) counts.set(r.orcid, r.n)
    return counts
  }

  let submitter = submitterR!.results[0] as
    | {
        id: string
        name: string
        email: string | null
        orcid: string | null
        affiliation: string | null
        createdAt: string
        status: string
      }
    | undefined
  const osfSubmitterId =
    sub.source === 'osf'
      ? sub.submitter_id !== 'osf:unknown'
        ? sub.submitter_id
        : ((authorsR!.results[0] as { person_id?: string | null } | undefined)?.person_id ?? null)
      : null
  if (!submitter && osfSubmitterId) {
    const p = osfPersonR!.results[0] as
      | {
          id: string
          name: string
          orcid: string | null
          affiliation: string | null
          osf_created_at: string | null
        }
      | undefined
    if (p) {
      submitter = {
        id: p.id,
        name: p.name,
        email: null,
        orcid: p.orcid,
        affiliation: p.affiliation,
        createdAt: p.osf_created_at ?? '',
        status: 'active',
      }
    }
  }

  // The submitter's ORCID record: theirs if they gave one on their profile, else the ORCID on
  // their own author entry.
  const submitterOrcid =
    submitter?.orcid ?? authorRows.find((a) => a.user_id === sub.submitter_id)?.orcid ?? null
  // Their PsyArXiv history on OSF: the submitter themself for imported history, else the OSF
  // account they linked to theirs, else whoever OSF knows by the submitter's ORCID.
  let osfLinked = false
  const osfFor = async (): Promise<OsfHistory | null> => {
    if (osfSubmitterId) return osfHistory(env, osfSubmitterId, 'osf-submitter')
    const linked =
      sub.source !== 'osf' && sub.submitter_id
        ? await osfPersonForUser(env, sub.submitter_id)
        : null
    osfLinked = !!linked
    if (linked) return osfHistory(env, linked, 'linked')
    if (!submitterOrcid) return null
    const personId = await osfPersonForOrcid(env, submitterOrcid)
    return personId ? osfHistory(env, personId, 'orcid') : null
  }
  const accountNames = async () => {
    const ids = [...new Set(authorRows.map((a) => a.user_id).filter((u): u is string => !!u))]
    const names = new Map<string, string>()
    if (!ids.length) return names
    const { results } = await env.DB.prepare(
      'SELECT u.id, u.name FROM json_each(?) j CROSS JOIN users u ON u.id = j.value',
    )
      .bind(JSON.stringify(ids))
      .all<{ id: string; name: string | null }>()
    for (const r of results) if (r.name) names.set(r.id, r.name)
    return names
  }
  const [counts, orcid, osf, accounts] = await Promise.all([
    catalogCounts(),
    submitterOrcid
      ? orcidRecord(env, d, submitterOrcid, waitUntil)
      : Promise.resolve<OrcidRecord | null>(null),
    osfFor(),
    accountNames(),
  ])
  const authors: AuthorOut[] = authorRows.map((a) => ({
    id: a.id,
    position: a.position,
    name: a.name,
    email: a.email,
    orcid: a.orcid,
    affiliation: a.affiliation,
    userId: a.user_id,
    catalogPreprints: a.orcid ? (counts.get(a.orcid) ?? 0) : 0,
    accountName: (() => {
      const account = a.user_id ? accounts.get(a.user_id) : undefined
      return account && namesDiffer(a.name, account) ? account : null
    })(),
  }))

  // Versions: the published preprint and what changed.
  let version: null | {
    preprintId: string
    currentVersion: number
    title: string
    abstract: string | null
    authors: string[]
    state: string
    changes: { title: boolean; abstract: boolean; authors: boolean }
  } = null
  if (sub.preprint_id) {
    const p = preprintR!.results[0] as
      | {
          id: string
          title: string
          abstract: string | null
          current_version: number
          state: string
        }
      | undefined
    if (p) {
      const names = (preprintAuthorsR!.results as { name: string }[]).map((r) => r.name)
      version = {
        preprintId: p.id,
        currentVersion: p.current_version,
        title: p.title,
        abstract: p.abstract,
        authors: names,
        state: p.state,
        changes: {
          title: p.title.trim() !== sub.title.trim(),
          abstract: (p.abstract ?? '').trim() !== sub.abstract.trim(),
          authors: names.join('|') !== authorRows.map((a) => a.name).join('|'),
        },
      }
    }
  }

  const events = (eventsR!.results as Record<string, unknown>[]).map((e) => ({
    id: e['id'] as string,
    kind: e['kind'] as string,
    actorId: e['actor_id'] as string | null,
    actorName: (e['actor_name'] as string | null) ?? null,
    actorRole: (e['actor_role'] as string | null) ?? null,
    fromState: e['from_state'] as string | null,
    toState: e['to_state'] as string | null,
    publicMessage: e['public_message'] as string | null,
    privateNote: e['private_note'] as string | null,
    data: e['data'] ? (JSON.parse(e['data'] as string) as Record<string, unknown>) : null,
    createdAt: e['created_at'] as string,
    supersededBy: (e['superseded_by'] as string | null) ?? null,
  }))
  const lastDecision = [...events].reverse().find((e) => e.data && 'checklist' in e.data)

  // The list holds this submission in its place even when it no longer matches (decided, or
  // flagged since): its neighbors are still the ones around it, but it has no position.
  const listed = neighboursR!.results as { id: string; inList: number }[]
  const queue = listed.map((r) => r.id)
  const at = queue.indexOf(id)
  const inList = !!listed[at]?.inList
  const claimant = claimR!.results[0] as { id: string; name: string } | undefined

  const declarations = await declarationRecord(env.DB, sub)

  const history: Record<string, number> = {}
  for (const r of historyR!.results as { state: string; n: number }[]) history[r.state] = r.n

  const license = licenseR!.results[0] as
    | { id: string; name: string; shortName: string | null; url: string | null }
    | undefined

  return {
    source: sub.source,
    /** Sent back with the decision: what this response shows (content-key.ts). */
    contentKey: await contentKey(
      sub,
      authorRows,
      (subjectsR!.results as { id: string }[]).map((s) => s.id),
    ),
    /** OSF history whose submitter wasn't recorded: `submitter` is the first author. */
    submitterInferred: sub.source === 'osf' && sub.submitter_id === 'osf:unknown',
    /** For OSF history: the submission on OSF (needs moderator access there). */
    osfUrl: sub.osf_id ? `https://osf.io/preprints/psyarxiv/${sub.osf_id}/` : null,
    submission: {
      id: sub.id,
      state: sub.state,
      preprintId: sub.preprint_id,
      version: sub.version,
      title: sub.title,
      abstract: sub.abstract,
      language: sub.language,
      tags: parseList(sub.tags),
      hasCoi: sub.has_coi == null ? null : !!sub.has_coi,
      coiStatement: sub.coi_statement,
      dataStatus: sub.data_status,
      dataLinks: parseList(sub.data_links),
      preregStatus: sub.prereg_status,
      preregLinks: parseList(sub.prereg_links),
      materialsStatus: sub.materials_status,
      materialsLinks: parseList(sub.materials_links),
      supplementLinks: readSupplements(sub.supplement_links),
      publicationDoi: sub.publication_doi,
      changeNote: sub.change_note,
      submittedAt: sub.submitted_at,
      /** What the submitter confirmed at the latest submit; null for OSF history. */
      declarations,
      decidedAt: sub.decided_at,
      createdAt: sub.created_at,
    },
    file: sub.file_hash
      ? {
          url: `/files/${sub.file_hash}/${encodeURIComponent(sub.file_name ?? 'manuscript')}`,
          name: sub.file_name,
          size: sub.file_size,
          mime: sub.file_mime,
        }
      : // An OSF history submission whose file was never copied has none: files are only ever
        // served from here (tools/osf/history-files.mjs copied what OSF would give).
        null,
    license: license ?? null,
    authors,
    subjects: subjectsR!.results as {
      id: string
      name: string
      parentId: string | null
      parentName: string | null
    }[],
    submitter: submitter ?? null,
    trust: {
      accountCreatedAt: submitter?.createdAt ?? null,
      submitterOrcid,
      orcid,
      soloAuthor: authors.length === 1,
      // Submitting for the authors is allowed; moderators see it, since the relationship is
      // theirs to judge. OSF history has no accounts to compare.
      submitterNotAuthor:
        sub.source === 'native' && !authorRows.some((a) => a.user_id === sub.submitter_id),
      authorsWithOrcid: authors.filter((a) => a.orcid).length,
      history,
      priorWithdrawals: (withdrawnR!.results[0] as { n: number } | undefined)?.n ?? 0,
      otherPending: otherR!.results as { id: string; title: string; submittedAt: string | null }[],
      priorDeclines: declinesR!.results as {
        id: string
        title: string
        decidedAt: string | null
      }[],
      submitterBlocked: submitter?.status === 'blocked',
      osf,
      /** The submitter has linked an OSF account here (native submissions). */
      osfLinked,
    },
    version,
    events,
    lastChecklist:
      (lastDecision?.data?.['checklist'] as Record<string, string> | undefined) ?? null,
    lastDecision: lastDecision
      ? {
          kind: lastDecision.kind,
          actorName: lastDecision.actorName,
          createdAt: lastDecision.createdAt,
        }
      : null,
    earlierDecisions: (earlierR!.results as Record<string, unknown>[]).map((e) => {
      const entityId = e['entityId'] as string
      const fromOsf = !!e['fromOsf']
      return {
        id: e['id'] as string,
        version: (e['version'] as number | null) ?? null,
        outcome: e['toState'] as string,
        at: e['at'] as string,
        message: (e['message'] as string | null) ?? null,
        moderatorName: (e['moderatorName'] as string | null) ?? null,
        fromOsf,
        replaced: !!e['replaced'],
        link:
          e['entityType'] === 'preprint'
            ? `/staff/preprints/${entityId}`
            : fromOsf
              ? `/staff/decisions/${entityId}`
              : `/staff/submissions/${entityId}`,
      }
    }),
    flags: flagsR!.results,
    claim:
      claimant && claimIsLive(sub.claimed_at)
        ? {
            userId: claimant.id,
            name: claimant.name,
            at: sub.claimed_at,
            mine: claimant.id === viewerId,
          }
        : null,
    moderators: (modsR!.results as { id: string; name: string; languages: string }[]).map((m) => ({
      id: m.id,
      name: m.name,
      languages: parseList(m.languages),
    })),
    queue: {
      position: inList ? at + 1 : null,
      total: inList ? queue.length : queue.length - 1,
      prevId: at > 0 ? queue[at - 1]! : null,
      nextId: at >= 0 ? (queue[at + 1] ?? null) : (queue[0] ?? null),
    },
  }
}
