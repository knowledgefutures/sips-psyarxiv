/**
 * Moderator side: the queue, the review screen's data, decisions, flags, discussion, the soft
 * lock, the Crossref preview, withdrawal requests and moderator-initiated withdrawals.
 *
 * Every write checks the state machine (`canTake`, src/shared/workflow.ts) and lands in the
 * event log, and every decision notifies all of the submission's authors.
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { ACCEPT_DOI_NOTE } from '~/shared/author-emails'
import {
  ACTION_FOR_STATE,
  changeRule,
  DECISION_EVENT_KINDS,
  replacesLine,
} from '~/shared/decision-change'
import { splitVersionedId } from '~/shared/preprint-urls'
import { isAdmin } from '~/shared/roles'
import { ACTIONS, canTake, type SubmissionAction } from '~/shared/workflow'

import { catalogPathsFor, edgeCachedJson, purge, type CachePolicy } from '../cache'
import { markCatalogChanged } from '../catalog/aggregates'
import { getPreprint } from '../catalog/search'
import { listChecks, unknownCheckKeys } from '../checks'
import { db, readReplica } from '../db'
import { doiHealth } from '../dois/health'
import { depositInput, submissionRecord } from '../dois/input'
import {
  checkRegistrations,
  osfDoiCandidates,
  parseOsfDois,
  queueOsfDois,
} from '../dois/osf-unregistered'
import { doiSettings } from '../dois/scheme'
import {
  doiDeps,
  doiTrouble,
  markDoisStale,
  registerAgain,
  retryDoi,
  sendDoisSoon,
  versionsWithoutRecord,
} from '../dois/sync'
import type { AppContext, AppEnv } from '../env'
import { logEvent } from '../events'
import { HttpError, now, readBody } from '../http'
import { containsPattern, versionPrefixPattern } from '../like'
import { requireRole } from '../middleware'
import {
  ACCOUNT_ACTORS,
  decisionCounts,
  decisionFlag,
  decisionSearchId,
  flaggedSubmissions,
} from '../moderation/decisions'
import { ACTOR_JOINS, ACTOR_NAME, osfHistory } from '../moderation/osf'
import {
  osfHistoryEnds,
  overviewModerators,
  overviewQueue,
  overviewTrends,
} from '../moderation/overview'
import {
  STAFF_PREPRINT_STATUSES,
  staffPreprintCounts,
  staffPreprints,
  type StaffPreprintStatus,
} from '../moderation/preprints'
import { publishSubmission } from '../moderation/publish'
import {
  nextInQueue,
  queueFilter,
  queueFilterFrom,
  queueIdsQuery,
} from '../moderation/queue-filter'
import { PURGEABLE, purgeRemoved } from '../moderation/removal'
import {
  claimIsLive,
  loadSubmission,
  reviewPayload,
  type SubmissionRow,
} from '../moderation/review'
import { acceptedVersion, unpublishAccepted, type AcceptData } from '../moderation/unpublish'
import {
  REMOVAL_REASONS,
  removeFiles,
  restorable,
  restorePreprint,
  withdrawPreprint as withdrawInDb,
  type RemovalReason,
} from '../moderation/withdrawal'
import {
  decisionAddresses,
  notifyAddresses,
  notifyAuthors,
  notifyOne,
  notifyPreprintAuthors,
} from '../notify'
import { managesPreprint } from '../submissions/access'
import { appealFor, copyForResubmission } from '../submissions/appeal'

const DECISION_SUBJECT: Record<string, (title: string) => string> = {
  accept: (t) => `Accepted on PsyArXiv: ${t}`,
  request_revisions: (t) => `Revisions requested: ${t}`,
  reject: (t) => `Not accepted on PsyArXiv: ${t}`,
  decline: (t) => `Not accepted on PsyArXiv: ${t}`,
}

/** Keys are checked against `moderation_checks` in the handler. */
const Checklist = z.record(z.string().max(60), z.enum(['pass', 'fail', 'na']))

const Decision = z.object({
  action: z.enum(['accept', 'request_revisions', 'reject', 'decline']),
  message: z.string().trim().min(1, 'Write a message to the authors'),
  privateNote: z.string().trim().optional(),
  checklist: Checklist.default({}),
  templateId: z.string().optional(),
  /** The review payload's `contentKey`; an accept needs it. */
  contentKey: z.string().max(64).optional(),
})

const Bulk = z.object({
  ids: z.array(z.string()).min(1).max(50),
  action: z.enum(['reject', 'decline']),
  message: z.string().trim().min(1, 'Write a message to the authors'),
  privateNote: z.string().trim().optional(),
  templateId: z.string().optional(),
})

const Flag = z.object({
  kind: z.enum(schema.FLAG_KINDS),
  value: z.string().trim().max(8).optional(),
  note: z.string().trim().max(500).optional(),
})

const WithdrawalDecision = z.object({
  action: z.enum(['approve', 'decline']),
  publicReason: z.string().trim().optional(),
  message: z.string().trim().min(1, 'Write a message to the authors'),
  privateNote: z.string().trim().optional(),
  templateId: z.string().optional(),
  /** Also remove the files, with the staff-only category; null or absent keeps them. */
  removeFiles: z.enum(REMOVAL_REASONS).nullable().optional(),
})

const Withdraw = z.object({
  publicReason: z.string().trim().min(3, 'Enter the public reason shown with the withdrawal'),
  message: z.string().trim().optional(),
  privateNote: z.string().trim().optional(),
  templateId: z.string().optional(),
  removeFiles: z.enum(REMOVAL_REASONS).nullable().optional(),
})

const RemoveFiles = z.object({
  category: z.enum(REMOVAL_REASONS),
  privateNote: z.string().trim().optional(),
})

const Restore = z.object({
  privateNote: z.string().trim().min(3, 'Write a note on why it is restored'),
})

const Purge = z.object({
  /** Only preprints removed at least this many days ago; null for all of them. */
  olderThanDays: z.number().int().min(0).max(3650).nullable(),
})

const nonEmpty = (s: string | undefined) => (s && s.length ? s : null)

/** Withdrawing and removing are for admins only. */
function requireAdmin(c: AppContext, what: string): void {
  if (!isAdmin(c.get('user').role)) throw new HttpError(403, `Only admins can ${what}.`)
}

/**
 * Imported OSF history is read-only here: OSF's moderators decide those submissions until
 * cutover, so nothing in this site's queue may act on them.
 */
function requireNative(sub: Pick<SubmissionRow, 'source'>) {
  if (sub.source === 'osf') {
    throw new HttpError(409, 'This submission is on OSF and is decided there until the migration')
  }
}

async function bumpTemplate(c: AppContext, templateId: string | undefined) {
  if (!templateId) return
  await c.env.DB.prepare('UPDATE message_templates SET usage_count = usage_count + 1 WHERE id = ?')
    .bind(templateId)
    .run()
}

/** The oldest pending submission other than `exceptId` that nobody else has open. */
async function nextPending(c: AppContext, exceptId: string | null): Promise<string | null> {
  const { results } = await queueIdsQuery(
    c.env.DB,
    queueFilterFrom(c.req.query()),
    exceptId ?? '',
  ).all<{ id: string; claimedBy: string | null; claimedAt: string | null }>()
  return nextInQueue(results, exceptId, c.get('user').id, claimIsLive)
}

/** A decision changed after it was taken (shared/decision-change.ts): why, for the record. */
interface Change {
  note: string
}

/**
 * Take a decision on one submission: state change, publish on accept, event, authors told.
 * Shared by the single and bulk endpoints, and by a changed decision (`change`), which replaces
 * the standing one: an accept taken back first, then the new outcome as any decision.
 */
async function decide(
  c: AppContext,
  id: string,
  action: SubmissionAction,
  message: string,
  privateNote: string | null,
  checklist: Record<string, string>,
  templateId: string | undefined,
  extra: Record<string, unknown> = {},
  change?: Change,
  /** What the moderator was shown; an accept publishes nothing else. */
  contentKey?: string,
) {
  if (action === 'accept' && !contentKey) {
    throw new HttpError(409, 'This page is out of date. Reload it to accept the submission.')
  }
  const user = c.get('user')
  const sub = await loadSubmission(c.env, id)
  requireNative(sub)
  const standing = change ? await standingDecision(c.env.DB, id, sub.state) : null
  if (change) {
    const rule = await changeRuleFor(c, sub)
    if (!rule.ok) throw new HttpError(409, rule.reason)
    if (!rule.targets.includes(action)) {
      throw new HttpError(409, `"${ACTIONS[action].label}" is the decision it already has.`)
    }
    message = `${replacesLine(sub.decided_at)}\n\n${message}`
  } else if (!canTake(action, sub.state as schema.SubmissionState)) {
    throw new HttpError(
      409,
      `This submission is ${sub.state.replace('_', ' ')}, so "${ACTIONS[action].label}" is not available. Another moderator may already have decided it.`,
    )
  }
  // As at submit (routes/submissions.ts): their access may have changed since. Asked before the
  // state changes, since an accepted version gives whoever started it access.
  if (
    action === 'accept' &&
    sub.preprint_id &&
    !(await managesPreprint(c.env.DB, sub.submitter_id, sub.preprint_id))
  ) {
    throw new HttpError(
      409,
      'The author who started this version can no longer update the preprint, so it cannot be accepted.',
    )
  }
  const to = ACTIONS[action].to!

  const stamp = now()
  // Take the submission before anything else: the state guard in the WHERE makes a race lose
  // cleanly — two moderators, or a moderator and an author canceling — before anything is
  // published. A new decision also closes any appeal of the one before.
  const res = await c.env.DB.prepare(
    `UPDATE submissions SET state = ?, decided_at = ?, decided_by = ?, claimed_by = NULL,
       claimed_at = NULL, appeal_state = NULL, appeal_at = NULL, updated_at = ?
     WHERE id = ? AND state = ?`,
  )
    .bind(to, stamp, user.id, stamp, id, sub.state)
    .run()
  if (!res.meta.changes)
    throw new HttpError(409, 'Another moderator has already decided this submission')

  // A changed accept: out of the catalog before anything else is said about it.
  let unpublished: Awaited<ReturnType<typeof unpublishAccepted>> | null = null
  if (change && sub.state === 'accepted') {
    try {
      unpublished = await unpublishAccepted(c.env, id, (standing?.data ?? {}) as AcceptData)
    } catch (err) {
      await c.env.DB.prepare(
        `UPDATE submissions SET state = ?, decided_at = ?, decided_by = ?, updated_at = ?
         WHERE id = ? AND state = ?`,
      )
        .bind(sub.state, sub.decided_at, sub.decided_by, now(), id, to)
        .run()
      throw err
    }
  }

  let published: Awaited<ReturnType<typeof publishSubmission>> | null = null
  if (action === 'accept') {
    try {
      published = await publishSubmission(c.env, id, contentKey)
    } catch (err) {
      // Put the submission back as it was, so the accept can be tried again.
      await c.env.DB.prepare(
        `UPDATE submissions SET state = ?, decided_at = ?, decided_by = ?, claimed_by = ?,
           claimed_at = ?, appeal_state = ?, appeal_at = ?, updated_at = ?
         WHERE id = ? AND state = ?`,
      )
        .bind(
          sub.state,
          sub.decided_at,
          sub.decided_by,
          sub.claimed_by,
          sub.claimed_at,
          sub.appeal_state,
          sub.appeal_at,
          now(),
          id,
          to,
        )
        .run()
      throw err
    }
  }

  // A new preprint has no address until it is published, so the SPA leaves a placeholder in
  // the message for us to fill.
  const link = published
    ? `${c.env.APP_URL}/preprint/${published.preprintId}`
    : `${c.env.APP_URL}/my/${id}`
  message = message.replace(/\{\{\s*url\s*\}\}|\[link to the preprint\]/g, link)

  const d = db(c)
  let changeId: string | null = null
  if (change) {
    // The change itself, then the new decision as any other. Its `to_state` stays empty so the
    // counts, which go by `to_state`, see only the decision.
    changeId = crypto.randomUUID()
    await d.insert(schema.events).values({
      id: changeId,
      entityType: 'submission',
      entityId: id,
      actorId: user.id,
      kind: 'decision_changed',
      fromState: sub.state,
      privateNote: change.note,
      data: {
        from: ACTION_FOR_STATE[sub.state as schema.SubmissionState] ?? sub.state,
        to: action,
        toState: to,
        replaces: standing?.id ?? null,
        ...(unpublished ? { unpublished } : {}),
      },
    })
    if (standing) {
      await c.env.DB.prepare('UPDATE events SET superseded_by = ? WHERE id = ?')
        .bind(changeId, standing.id)
        .run()
    }
    if (unpublished) {
      await logEvent(d, {
        entityType: 'preprint',
        entityId: unpublished.preprintId,
        actorId: user.id,
        kind: 'unpublished',
        fromState: 'published',
        data: {
          version: unpublished.version,
          submissionId: id,
          removedPreprint: unpublished.removedPreprint,
        },
      })
      await purge(c.env, catalogPathsFor(unpublished.preprintId, unpublished.version))
      await markCatalogChanged(c.env.DB)
      if (!unpublished.removedPreprint) sendDoisSoon(c.env, c.executionCtx, unpublished.preprintId)
    }
  }
  await logEvent(d, {
    entityType: 'submission',
    entityId: id,
    actorId: user.id,
    kind: action,
    fromState: sub.state,
    toState: to,
    publicMessage: message,
    privateNote,
    data: {
      checklist,
      ...(templateId ? { templateId } : {}),
      ...(published
        ? {
            preprintId: published.preprintId,
            version: published.version,
            // What taking this accept back would need (moderation/unpublish.ts).
            newPeople: published.newPeople,
            before: published.before,
          }
        : {}),
      ...(changeId ? { changeOf: changeId } : {}),
      ...extra,
    },
  })
  if (published) {
    await logEvent(d, {
      entityType: 'preprint',
      entityId: published.preprintId,
      actorId: user.id,
      kind: published.isNew ? 'published' : 'version_published',
      toState: 'published',
      data: { version: published.version, submissionId: id },
    })
    await purge(c.env, catalogPathsFor(published.preprintId))
    await markCatalogChanged(c.env.DB)
    // The new version's DOI; the earlier ones' too when this version names a journal article.
    if (published.journalDoiChanged) await markDoisStale(c.env.DB, published.preprintId)
    sendDoisSoon(c.env, c.executionCtx, published.preprintId)
  }
  await bumpTemplate(c, templateId)
  await notifyAddresses(d, c.env, id, await decisionAddresses(c.env.DB, id), {
    subject: DECISION_SUBJECT[action]!(sub.title),
    body: message,
    link: published ? `/preprint/${published.preprintId}` : `/my/${id}`,
    ...(published ? { note: ACCEPT_DOI_NOTE } : {}),
    templateName: `decision:${action}`,
  })
  return { state: to, published }
}

/** Who asked for the appeal waiting on a submission: the account, for telling them. */
async function appellant(
  c: AppContext,
  submissionId: string,
): Promise<{ id: string; email: string } | null> {
  return c.env.DB.prepare(
    `SELECT u.id, u.email FROM events e JOIN users u ON u.id = e.actor_id
     WHERE e.entity_type = 'submission' AND e.entity_id = ? AND e.kind = 'appeal_requested'
     ORDER BY e.created_at DESC LIMIT 1`,
  )
    .bind(submissionId)
    .first<{ id: string; email: string }>()
}

/**
 * An answer to an appeal: to the submitter and the corresponding author, and to whoever asked
 * (for one from OSF's history, whose authors may have no address here), each once.
 */
async function tellAppellant(
  c: AppContext,
  sub: SubmissionRow,
  n: { subject: string; body: string; link: string; templateName: string },
): Promise<number> {
  const d = db(c)
  const to = new Set(await decisionAddresses(c.env.DB, sub.id))
  const asker = await appellant(c, sub.id)
  if (asker) to.add(asker.email.toLowerCase())
  for (const addr of to) await notifyOne(d, c.env, addr, n, { type: 'submission', id: sub.id })
  return to.size
}

/** The event of the decision a submission stands on now: its latest, not replaced. */
async function standingDecision(
  db: D1Database,
  submissionId: string,
  state: string,
): Promise<{ id: string; data: Record<string, unknown> | null } | null> {
  const row = await db
    .prepare(
      `SELECT id, data FROM events
       WHERE entity_type = 'submission' AND entity_id = ? AND to_state = ?
         AND kind IN (SELECT value FROM json_each(?)) AND superseded_by IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(submissionId, state, JSON.stringify(DECISION_EVENT_KINDS))
    .first<{ id: string; data: string | null }>()
  if (!row) return null
  return { id: row.id, data: row.data ? (JSON.parse(row.data) as Record<string, unknown>) : null }
}

/** Whether this staff member may change this submission's decision, and to what. */
async function changeRuleFor(c: AppContext, sub: SubmissionRow) {
  const user = c.get('user')
  const v =
    sub.state === 'accepted' && sub.source === 'native'
      ? await acceptedVersion(c.env.DB, sub.id)
      : null
  return changeRule({
    role: user.role,
    userId: user.id,
    source: sub.source as 'native' | 'osf',
    state: sub.state as schema.SubmissionState,
    decidedBy: sub.decided_by,
    ...(v
      ? {
          accepted: {
            published: v.preprintState === 'published',
            latest: v.currentVersion === v.version,
            newerOpen: v.newerOpen,
            withdrawalOpen: v.withdrawalOpen,
            doi: v.doi,
          },
        }
      : {}),
  })
}

async function withdrawPreprint(
  c: AppContext,
  preprintId: string,
  publicReason: string,
  filesRemoved: RemovalReason | null = null,
): Promise<void> {
  await withdrawInDb(c.env.DB, preprintId, publicReason, filesRemoved)
  await purgePreprintPaths(c, preprintId)
  await markCatalogChanged(c.env.DB)
  // Each version's DOI record, marked withdrawn; the sweep sends it if Doily is down now.
  sendDoisSoon(c.env, c.executionCtx, preprintId)
}

/** The edge cache's copies of a preprint's records, each version's included. */
async function purgePreprintPaths(c: AppContext, preprintId: string): Promise<void> {
  const row = await c.env.DB.prepare(
    'SELECT max(version) AS n FROM preprint_versions WHERE preprint_id = ?',
  )
    .bind(preprintId)
    .first<{ n: number | null }>()
  await purge(c.env, catalogPathsFor(preprintId, row?.n ?? 0))
}

/** `DOI_PREFIX`, or a 409 saying what is wrong with it. */
function doiPrefixOrThrow(env: AppContext['env']): string {
  try {
    return doiSettings(env).prefix
  } catch (err) {
    throw new HttpError(409, (err as Error).message)
  }
}

/** The submission an accepted preprint came from, for telling all of its authors. */
async function latestSubmissionFor(c: AppContext, preprintId: string): Promise<string | null> {
  const row = await c.env.DB.prepare(
    `SELECT id FROM submissions WHERE preprint_id = ? AND state = 'accepted'
     ORDER BY decided_at DESC LIMIT 1`,
  )
    .bind(preprintId)
    .first<{ id: string }>()
  return row?.id ?? null
}

/**
 * The overview's figures over time and per moderator: the same for every staff member and slow
 * to change, so kept ten minutes (and served up to an hour stale while one refresh runs).
 * Internal cache keys only; never sent to a browser with these headers.
 */
const STAFF_FIGURES: CachePolicy = { fresh: 600, stale: 3600, browser: 0 }

export const moderationRoutes = new Hono<AppEnv>()
  .use('*', requireRole('moderator'))

  /** Counts beside the staff sidebar's links. Feedback is for admins, so only they get it. */
  .get('/summary', async (c) => {
    const row = await c.env.DB.prepare(
      `SELECT (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native') AS pending,
              (SELECT count(*) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS withdrawals,
              (SELECT count(*) FROM feedback WHERE status = 'new') AS feedback,
              (SELECT count(*) FROM version_dois WHERE ${doiTrouble()}) AS dois,
              (SELECT count(*) FROM submissions WHERE appeal_state = 'requested') AS appeals`,
    ).first<{
      pending: number
      withdrawals: number
      feedback: number
      dois: number
      appeals: number
    }>()
    const admin = isAdmin(c.get('user').role)
    // The banner on Staff → DOIs counts as one more.
    const { problem } = await doiHealth(doiDeps(c.env))
    return c.json({
      pending: row?.pending ?? 0,
      withdrawals: row?.withdrawals ?? 0,
      feedback: admin ? (row?.feedback ?? 0) : null,
      dois: (row?.dois ?? 0) + (problem ? 1 : 0),
      appeals: row?.appeals ?? 0,
    })
  })

  /**
   * Version DOIs that need a look: refused, waiting after an error, or pending for over an
   * hour; and what keeps them all from going, when it is the connection or the setup.
   */
  .get('/dois', async (c) => {
    const [{ results }, health] = await Promise.all([
      c.env.DB.prepare(
        `SELECT d.preprint_id AS preprintId, d.version, d.kind, d.doi, d.status, d.mode, d.stale,
           d.error, d.error_code AS errorCode, d.error_at AS errorAt,
           datetime(coalesce(d.sent_at, d.changed_at, d.created_at)) AS since,
           coalesce(v.title, p.title) AS title, p.state AS preprintState
         FROM version_dois d LEFT JOIN preprint_versions v ON v.id = d.version_id
           LEFT JOIN preprints p ON p.id = d.preprint_id
         WHERE ${doiTrouble('d')}
         ORDER BY since LIMIT 200`,
      ).all(),
      doiHealth(doiDeps(c.env)),
    ])
    return c.json({ dois: results, health })
  })

  /**
   * The staff overview: what is waiting (live), and each moderator's decisions (kept ten
   * minutes in the edge cache; reading them goes through every linked moderator's events).
   */
  .get('/overview', async (c) => {
    const [queue, moderators] = await Promise.all([
      overviewQueue(c.env.DB),
      edgeCachedJson(c, STAFF_FIGURES, `${c.env.APP_URL}/__staff/moderators`, () =>
        overviewModerators(c.env.DB),
      ),
    ])
    if (!isAdmin(c.get('user').role)) queue.feedback = 0
    return c.json({ queue, moderators: moderators ?? [] })
  })

  /**
   * Moderation over time, OSF's history and this site's joined: `?unit=day|week|month`. The
   * same for every staff member, so kept ten minutes in the edge cache.
   */
  .get('/trends', async (c) => {
    const u = c.req.query('unit')
    const unit = u === 'month' || u === 'day' ? u : 'week'
    const [rows, osfUntil] = await Promise.all([
      edgeCachedJson(c, STAFF_FIGURES, `${c.env.APP_URL}/__staff/trends?unit=${unit}`, () =>
        overviewTrends(c.env.DB, unit),
      ),
      osfHistoryEnds(c.env.DB),
    ])
    return c.json({ unit, rows: rows ?? [], osfUntil })
  })

  /** Every preprint, filtered and paged, with counts for the status tabs. */
  .get('/preprints', async (c) => {
    const q = (k: string) => c.req.query(k)?.trim() || undefined
    const status = (STAFF_PREPRINT_STATUSES as readonly string[]).includes(q('status') ?? '')
      ? (q('status') as StaffPreprintStatus)
      : 'all'
    const source = q('source')
    const has = q('has')
    const sort = q('sort')
    const year = Number(q('year'))
    const [list, counts] = await Promise.all([
      staffPreprints(c.env, {
        q: q('q'),
        status,
        source: source === 'osf' || source === 'native' ? source : undefined,
        subject: q('subject'),
        year: Number.isInteger(year) && year > 2000 ? year : undefined,
        has: has === 'journal' || has === 'withdrawal' ? has : undefined,
        sort:
          sort === 'oldest' || sort === 'title' || sort === 'relevance' || sort === 'newest'
            ? sort
            : q('q')
              ? 'relevance'
              : 'newest',
        page: Math.max(1, Number(q('page') ?? 1) || 1),
        perPage: 50,
      }),
      staffPreprintCounts(c.env),
    ])
    return c.json({ ...list, counts })
  })

  .get('/queue', async (c) => {
    const q = (k: string) => c.req.query(k)?.trim() || undefined
    const { where, binds, order } = queueFilter(q)

    const [rows, counts, flagCounts] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT s.id, s.title, s.language, s.version, s.preprint_id AS preprintId,
           s.submitted_at AS submittedAt, s.submitter_id AS submitterId, s.claimed_at AS claimedAt,
           s.change_note AS changeNote, s.source, s.appeal_at AS appealAt,
           coalesce(u.name, sp.name) AS submitterName, u.created_at AS submitterSince, u.orcid AS submitterOrcid,
           cu.name AS claimedByName, s.claimed_by AS claimedBy,
           (SELECT count(*) FROM submission_authors a WHERE a.submission_id = s.id) AS author_count,
           NOT EXISTS (SELECT 1 FROM submission_authors a WHERE a.submission_id = s.id
              AND a.user_id = s.submitter_id) AS notAuthor,
           (SELECT json_group_array(name) FROM (SELECT name FROM submission_authors a
              WHERE a.submission_id = s.id ORDER BY position LIMIT 5)) AS authorNames,
           (SELECT count(*) FROM submissions o WHERE o.submitter_id = s.submitter_id
              AND o.state = 'pending' AND o.source = 'native' AND o.id != s.id) AS otherPending,
           (SELECT count(*) FROM submissions o WHERE o.submitter_id = s.submitter_id
              AND o.state = 'declined' AND o.source = 'native' AND o.id != s.id) AS priorDeclines,
           (SELECT json_group_array(json_object('id', f.id, 'kind', f.kind, 'value', f.value))
              FROM submission_flags f WHERE f.submission_id = s.id AND f.resolved_at IS NULL) AS flags
         FROM submissions s
         LEFT JOIN users u ON u.id = s.submitter_id
         LEFT JOIN people sp ON sp.id = s.submitter_id
         LEFT JOIN users cu ON cu.id = s.claimed_by
         WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 200`,
      ).bind(...binds),
      c.env.DB.prepare(
        `SELECT
           (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native') AS all_,
           (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native' AND preprint_id IS NOT NULL) AS versions,
           (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native' AND language != 'en') AS nonEnglish,
           (SELECT count(DISTINCT f.submission_id) FROM submissions s JOIN submission_flags f ON f.submission_id = s.id
              WHERE s.state = 'pending' AND s.source = 'native' AND f.resolved_at IS NULL) AS flagged,
           (SELECT count(*) FROM submissions WHERE state = 'revisions_requested' AND source = 'native') AS withAuthors,
           (SELECT count(*) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS withdrawals,
           (SELECT count(*) FROM submissions WHERE source = 'osf') AS osfHistory,
           (SELECT count(*) FROM submissions WHERE appeal_state = 'requested') AS appealRequests`,
      ),
      c.env.DB.prepare(
        `SELECT f.kind, count(DISTINCT f.submission_id) AS n FROM submission_flags f
         JOIN submissions s ON s.id = f.submission_id
         WHERE s.state = 'pending' AND s.source = 'native' AND f.resolved_at IS NULL GROUP BY f.kind`,
      ),
    ])
    const cnt = counts!.results[0] as Record<string, number>
    return c.json({
      results: (rows!.results as Record<string, unknown>[]).map((r) => ({
        ...r,
        authorCount: r['author_count'],
        author_count: undefined,
        authorNames: JSON.parse((r['authorNames'] as string) ?? '[]'),
        submitterNotAuthor: r['source'] === 'native' && !!r['notAuthor'],
        notAuthor: undefined,
        flags: JSON.parse((r['flags'] as string) ?? '[]'),
        claimLive: claimIsLive(r['claimedAt'] as string | null),
      })),
      counts: {
        all: cnt['all_'] ?? 0,
        versions: cnt['versions'] ?? 0,
        nonEnglish: cnt['nonEnglish'] ?? 0,
        flagged: cnt['flagged'] ?? 0,
        withAuthors: cnt['withAuthors'] ?? 0,
        withdrawals: cnt['withdrawals'] ?? 0,
        osfHistory: cnt['osfHistory'] ?? 0,
        appealRequests: cnt['appealRequests'] ?? 0,
        flags: Object.fromEntries(
          (flagCounts!.results as { kind: string; n: number }[]).map((f) => [f.kind, f.n]),
        ),
      },
    })
  })

  .get('/next', async (c) => c.json({ id: await nextPending(c, c.req.query('after') ?? null) }))

  .get('/submissions/:id', async (c) => {
    const payload = await reviewPayload(
      c.env,
      c.req.param('id'),
      c.get('user').id,
      (p) => c.executionCtx.waitUntil(p),
      queueFilterFrom(c.req.query()),
    )
    // Whether this staff member may change the decision, and to what; for an appeal, where it
    // stands. Only for a decided submission.
    const sub = await loadSubmission(c.env, c.req.param('id'))
    const decided = !!ACTION_FOR_STATE[sub.state as schema.SubmissionState]
    return c.json({
      ...payload,
      change: decided ? await changeRuleFor(c, sub) : null,
      appeal: sub.appeal_state
        ? await appealFor(c.env.DB, sub.id, sub.appeal_state, sub.appeal_at)
        : null,
    })
  })

  .post('/submissions/:id/decision', async (c) => {
    const body = await readBody(c, Decision)
    const id = c.req.param('id')
    const unknown = await unknownCheckKeys(c.env.DB, Object.keys(body.checklist))
    if (unknown.length) throw new HttpError(400, `Unknown check: ${unknown.join(', ')}`)
    const result = await decide(
      c,
      id,
      body.action,
      body.message,
      nonEmpty(body.privateNote),
      body.checklist,
      body.templateId,
      {},
      undefined,
      body.contentKey,
    )
    return c.json({ ...result, nextId: await nextPending(c, id) })
  })

  /**
   * Change the standing decision (shared/decision-change.ts): moderators their own, admins any.
   * The new outcome goes as any decision does, its message opening with what it replaces, and
   * `note` says why, for the record.
   */
  .post('/submissions/:id/change-decision', async (c) => {
    const body = await readBody(
      c,
      Decision.extend({
        note: z.string().trim().min(3, 'Say why the decision is changing').max(5000),
      }),
    )
    const id = c.req.param('id')
    const unknown = await unknownCheckKeys(c.env.DB, Object.keys(body.checklist))
    if (unknown.length) throw new HttpError(400, `Unknown check: ${unknown.join(', ')}`)
    const result = await decide(
      c,
      id,
      body.action,
      body.message,
      nonEmpty(body.privateNote),
      body.checklist,
      body.templateId,
      {},
      { note: body.note },
      body.contentKey,
    )
    return c.json(result)
  })

  /**
   * After a successful appeal: an admin takes a rejected or declined submission back to
   * the queue for a new decision, flagged as an appeal so it is easy to find. The authors hear
   * when there is a message for them.
   */
  .post('/submissions/:id/reopen', async (c) => {
    const user = c.get('user')
    if (!isAdmin(user.role)) throw new HttpError(403, 'Only admins can reopen a submission.')
    const body = await readBody(
      c,
      z.object({
        note: z.string().trim().max(5000).optional(),
        message: z.string().trim().max(5000).optional(),
      }),
    )
    const id = c.req.param('id')
    const sub = await loadSubmission(c.env, id)
    requireNative(sub)
    if (!canTake('reopen', sub.state as schema.SubmissionState)) {
      throw new HttpError(409, 'Only a rejected or declined submission can be reopened.')
    }
    const stamp = now()
    // An appeal the author asked for here is granted by this (submissions/appeal.ts).
    const res = await c.env.DB.prepare(
      `UPDATE submissions SET state = 'pending', decided_at = NULL, decided_by = NULL,
         claimed_by = NULL, claimed_at = NULL,
         appeal_state = CASE WHEN appeal_state = 'requested' THEN 'granted' ELSE appeal_state END,
         updated_at = ? WHERE id = ? AND state = ?`,
    )
      .bind(stamp, id, sub.state)
      .run()
    if (!res.meta.changes) throw new HttpError(409, 'This submission changed; reload and try again')
    const d = db(c)
    await d.insert(schema.submissionFlags).values({
      submissionId: id,
      kind: 'appeal',
      note: nonEmpty(body.note),
      createdBy: user.id,
    })
    await logEvent(d, {
      entityType: 'submission',
      entityId: id,
      actorId: user.id,
      kind: 'reopened',
      fromState: sub.state,
      toState: 'pending',
      publicMessage: nonEmpty(body.message),
      privateNote: nonEmpty(body.note),
    })
    let notified = 0
    if (body.message) {
      notified = await tellAppellant(c, sub, {
        subject: `Reopened after your appeal: ${sub.title}`,
        body: body.message,
        link: `/my/${id}`,
        templateName: 'decision:reopen',
      })
    }
    return c.json({ state: 'pending', notified })
  })

  /**
   * An author's appeal (submissions/appeal.ts), answered by an admin: turned down with a message
   * to the authors. Granting one is Reopen above, or for a submission from OSF's history, which
   * cannot go back to this site's queue without its file, a new draft for the author (below).
   */
  .post('/submissions/:id/appeal/deny', async (c) => {
    requireAdmin(c, 'answer an appeal')
    const body = await readBody(
      c,
      z.object({
        message: z.string().trim().min(1, 'Write a message to the authors').max(5000),
        note: z.string().trim().max(5000).optional(),
      }),
    )
    const sub = await loadSubmission(c.env, c.req.param('id'))
    const res = await c.env.DB.prepare(
      `UPDATE submissions SET appeal_state = 'denied', updated_at = ?
       WHERE id = ? AND state = 'rejected' AND appeal_state = 'requested'`,
    )
      .bind(now(), sub.id)
      .run()
    if (!res.meta.changes)
      throw new HttpError(409, 'There is no appeal waiting on this submission.')
    await logEvent(db(c), {
      entityType: 'submission',
      entityId: sub.id,
      actorId: c.get('user').id,
      kind: 'appeal_denied',
      publicMessage: body.message,
      privateNote: nonEmpty(body.note),
    })
    const notified = await tellAppellant(c, sub, {
      subject: `Your appeal: ${sub.title}`,
      body: body.message,
      link: sub.source === 'osf' ? '/my' : `/my/${sub.id}`,
      templateName: 'appeal:denied',
    })
    return c.json({ appealState: 'denied', notified })
  })

  .post('/submissions/:id/appeal/grant', async (c) => {
    requireAdmin(c, 'answer an appeal')
    const body = await readBody(
      c,
      z.object({
        message: z.string().trim().max(5000).optional(),
        note: z.string().trim().max(5000).optional(),
      }),
    )
    const sub = await loadSubmission(c.env, c.req.param('id'))
    if (sub.source !== 'osf') {
      throw new HttpError(409, 'Reopen this submission to grant the appeal.')
    }
    const asker = await appellant(c, sub.id)
    if (!asker) throw new HttpError(409, 'There is no appeal waiting on this submission.')
    const res = await c.env.DB.prepare(
      `UPDATE submissions SET appeal_state = 'granted', updated_at = ?
       WHERE id = ? AND state = 'rejected' AND appeal_state = 'requested'`,
    )
      .bind(now(), sub.id)
      .run()
    if (!res.meta.changes)
      throw new HttpError(409, 'There is no appeal waiting on this submission.')
    const draftId = await copyForResubmission(c.env, sub.id, asker.id)
    const user = c.get('user')
    const d = db(c)
    // Flagged now, so it shows under Appeals when the author submits it.
    await d.insert(schema.submissionFlags).values({
      submissionId: draftId,
      kind: 'appeal',
      note: nonEmpty(body.note) ?? 'Appeal of a rejection on OSF, granted',
      createdBy: user.id,
    })
    await logEvent(d, {
      entityType: 'submission',
      entityId: sub.id,
      actorId: user.id,
      kind: 'appeal_granted',
      publicMessage: nonEmpty(body.message),
      privateNote: nonEmpty(body.note),
      data: { newSubmissionId: draftId },
    })
    await logEvent(d, {
      entityType: 'submission',
      entityId: draftId,
      actorId: user.id,
      kind: 'created',
      toState: 'draft',
      data: { appealOf: sub.id },
    })
    await notifyOne(
      d,
      c.env,
      asker.email,
      {
        subject: `Your appeal: ${sub.title}`,
        body:
          body.message?.trim() ||
          `Your appeal was successful. We have started a new submission from "${sub.title}" for you: add the manuscript, check the details, and submit it for moderation.`,
        link: `/submit/${draftId}`,
        templateName: 'appeal:granted',
      },
      { type: 'submission', id: draftId },
    )
    return c.json({ appealState: 'granted', draftId })
  })

  .post('/submissions/bulk-decision', async (c) => {
    const body = await readBody(c, Bulk)
    const done: string[] = []
    const failed: { id: string; error: string }[] = []
    for (const id of body.ids) {
      try {
        // One message for the batch; each submission's title and first author go in here,
        // where the review screen fills them in the browser.
        const sub = await loadSubmission(c.env, id)
        const first = await c.env.DB.prepare(
          'SELECT name FROM submission_authors WHERE submission_id = ? ORDER BY position LIMIT 1',
        )
          .bind(id)
          .first<{ name: string }>()
        const message = body.message
          // As functions: in a replacement string, `$&` or `$'` in a title would be a pattern.
          .replace(/\{\{\s*title\s*\}\}/g, () => sub.title)
          .replace(/\{\{\s*authorName\s*\}\}/g, () => first?.name ?? 'author')
        await decide(c, id, body.action, message, nonEmpty(body.privateNote), {}, body.templateId, {
          bulk: body.ids.length,
        })
        done.push(id)
      } catch (err) {
        failed.push({ id, error: err instanceof Error ? err.message : String(err) })
      }
    }
    return c.json({ done, failed })
  })

  .post('/submissions/:id/flags', async (c) => {
    const body = await readBody(c, Flag)
    const id = c.req.param('id')
    requireNative(await loadSubmission(c.env, id))
    if (body.kind === 'language' && !body.value) throw new HttpError(422, 'Choose the language')
    const d = db(c)
    const [flag] = await d
      .insert(schema.submissionFlags)
      .values({
        submissionId: id,
        kind: body.kind,
        value: body.value ?? null,
        note: body.note ?? null,
        createdBy: c.get('user').id,
      })
      .returning()
    await logEvent(d, {
      entityType: 'submission',
      entityId: id,
      actorId: c.get('user').id,
      kind: 'flagged',
      privateNote: body.note ?? null,
      data: { flag: body.kind, value: body.value ?? null },
    })
    return c.json(flag, 201)
  })

  .delete('/flags/:flagId', async (c) => {
    const d = db(c)
    const [flag] = await d
      .select()
      .from(schema.submissionFlags)
      .where(eq(schema.submissionFlags.id, c.req.param('flagId')))
    if (!flag) throw new HttpError(404, 'No such flag')
    await d
      .update(schema.submissionFlags)
      .set({ resolvedAt: now(), updatedAt: now() })
      .where(eq(schema.submissionFlags.id, flag.id))
    await logEvent(d, {
      entityType: 'submission',
      entityId: flag.submissionId,
      actorId: c.get('user').id,
      kind: 'unflagged',
      data: { flag: flag.kind, value: flag.value },
    })
    return c.json({ ok: true })
  })

  .post('/submissions/:id/comments', async (c) => {
    const { body } = await readBody(c, z.object({ body: z.string().trim().min(1).max(5000) }))
    const id = c.req.param('id')
    requireNative(await loadSubmission(c.env, id))
    await logEvent(db(c), {
      entityType: 'submission',
      entityId: id,
      actorId: c.get('user').id,
      kind: 'comment',
      privateNote: body,
    })
    return c.json({ ok: true }, 201)
  })

  .post('/submissions/:id/claim', async (c) => {
    const id = c.req.param('id')
    const sub = await loadSubmission(c.env, id)
    if (sub.source === 'osf') return c.json({ claimed: false })
    const me = c.get('user').id
    // Advisory: opening a claimed item tells you who has it, and only takes it over once
    // their claim has gone stale.
    if (sub.claimed_by && sub.claimed_by !== me && claimIsLive(sub.claimed_at)) {
      return c.json({ claimed: false, by: sub.claimed_by })
    }
    if (sub.state !== 'pending') return c.json({ claimed: false })
    await c.env.DB.prepare('UPDATE submissions SET claimed_by = ?, claimed_at = ? WHERE id = ?')
      .bind(me, now(), id)
      .run()
    return c.json({ claimed: true })
  })

  .post('/submissions/:id/release', async (c) => {
    await c.env.DB.prepare(
      'UPDATE submissions SET claimed_by = NULL, claimed_at = NULL WHERE id = ? AND claimed_by = ?',
    )
      .bind(c.req.param('id'), c.get('user').id)
      .run()
    return c.json({ ok: true })
  })

  /** What this version would send Doily for its DOI, which is registered on acceptance. */
  .get('/submissions/:id/deposit', async (c) => {
    const mode = (await doiDeps(c.env).registrar?.mode()) ?? null
    const record = await submissionRecord(c.env.DB, c.req.param('id'), mode)
    if (!record) throw new HttpError(404, 'No such submission')
    return c.json(depositInput(record, c.env.APP_URL))
  })

  /**
   * Each DOI from Doily, the base (version 0) first: pending, registered or failed, its mode, and
   * why. The routes below take version 0 for the base. `withoutRecord`: imported versions left
   * without a DOI of their own, having no record of their own to send.
   */
  .get('/preprints/:id/dois', async (c) => {
    const id = c.req.param('id')
    const withoutRecord = await versionsWithoutRecord(c.env.DB, c.env, id)
    const { results } = await c.env.DB.prepare(
      `SELECT version, kind, doi, status, mode, stale, error, error_code AS errorCode,
         error_at AS errorAt, sent_at AS sentAt, registered_at AS registeredAt,
         checked_at AS checkedAt
       FROM version_dois WHERE preprint_id = ? ORDER BY version`,
    )
      .bind(id)
      .all()
    return c.json({ dois: results, withoutRecord })
  })

  /**
   * Admins: deposit a version's DOI afresh, as when a version that only has a test DOI should get
   * a real one once the project is live. Refused for a live DOI.
   */
  .post('/preprints/:id/dois/:version/register-again', requireRole('admin'), async (c) => {
    const preprintId = c.req.param('id')
    const version = Number(c.req.param('version'))
    const row = await c.env.DB.prepare(
      'SELECT version_id, doi, mode, status FROM version_dois WHERE preprint_id = ? AND version = ?',
    )
      .bind(preprintId, version)
      .first<{ version_id: string; doi: string | null; mode: string | null; status: string }>()
    if (!row) throw new HttpError(404, 'This version has no DOI from Doily')
    const result = await registerAgain(c.env.DB, row.version_id)
    if (result === 'live') {
      throw new HttpError(409, 'This version already has a live DOI; it cannot be replaced')
    }
    if (result === 'purged') {
      throw new HttpError(409, 'This preprint was purged, so it gets no new DOI.')
    }
    if (result === 'busy') {
      throw new HttpError(409, 'This DOI is being sent right now. Try again in a few minutes.')
    }
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: preprintId,
      actorId: c.get('user').id,
      kind: 'doi_register_again',
      data: { version, doi: row.doi, mode: row.mode, status: row.status },
    })
    await purgePreprintPaths(c, preprintId)
    sendDoisSoon(c.env, c.executionCtx, preprintId)
    return c.json({ ok: true })
  })

  /**
   * Admins: OSF versions whose DOI doi.org does not know (OSF's deposit failed or never ran), by
   * date posted or as pasted. Nothing changes; `queue` below does (dois/osf-unregistered.ts).
   */
  .post('/dois/osf-unregistered/check', requireRole('admin'), async (c) => {
    const body = await readBody(
      c,
      z.object({
        since: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        dois: z.string().max(100_000).nullish(),
      }),
    )
    const prefix = doiPrefixOrThrow(c.env)
    const pasted = parseOsfDois(body.dois ?? '', prefix)
    const { candidates, more } = await osfDoiCandidates(c.env.DB, prefix, {
      since: body.since ?? null,
      dois: pasted.dois,
    })
    const checked = await checkRegistrations(candidates)
    const found = new Set(candidates.map((x) => x.doi.toLowerCase()))
    return c.json({
      prefix,
      more,
      unregistered: checked.filter((x) => x.registration === 'unregistered'),
      registered: checked.filter((x) => x.registration === 'registered').length,
      unknown: checked.filter((x) => x.registration === 'unknown').map((x) => x.doi),
      // Pasted but not a candidate: not an OSF version's own DOI here, already has a DOI row, not
      // published, or no record of its own.
      skipped: pasted.dois.filter((d) => !found.has(d)),
      bad: pasted.bad,
    })
  })

  /**
   * Admins: queue these versions' DOIs, under OSF's own names, for the sweep (25 every ten
   * minutes). Each is checked with doi.org again first, and against the rules at insert.
   */
  .post('/dois/osf-unregistered/queue', requireRole('admin'), async (c) => {
    const body = await readBody(
      c,
      z.object({ versionIds: z.array(z.string().min(1).max(64)).min(1).max(300) }),
    )
    const prefix = doiPrefixOrThrow(c.env)
    const { results } = await c.env.DB.prepare(
      `SELECT id AS versionId, preprint_id AS preprintId, doi FROM preprint_versions
       WHERE id IN (SELECT value FROM json_each(?)) AND doi IS NOT NULL`,
    )
      .bind(JSON.stringify(body.versionIds))
      .all<{ versionId: string; preprintId: string; doi: string }>()
    const checked = await checkRegistrations(results)
    const queued = await queueOsfDois(
      c.env.DB,
      prefix,
      checked.filter((x) => x.registration === 'unregistered').map((x) => x.versionId),
    )
    const byId = new Map(checked.map((x) => [x.versionId, x]))
    for (const versionId of queued) {
      const v = byId.get(versionId)!
      await logEvent(db(c), {
        entityType: 'preprint',
        entityId: v.preprintId,
        actorId: c.get('user').id,
        kind: 'doi_osf_unregistered_queued',
        data: { versionId, doi: v.doi },
      })
    }
    // Pages keep showing OSF's DOI (`doiPending` is only for a version with none), which is the
    // one deposited, so nothing to purge.
    return c.json({ queued, notQueued: body.versionIds.length - queued.length })
  })

  /**
   * Send a version's deposit again, once what Crossref refused is fixed. A purged preprint's
   * goes as the record a purge leaves; one never registered has nothing to send.
   */
  .post('/preprints/:id/dois/:version/retry', async (c) => {
    const preprintId = c.req.param('id')
    const version = Number(c.req.param('version'))
    const row = await c.env.DB.prepare(
      'SELECT version_id, status FROM version_dois WHERE preprint_id = ? AND version = ?',
    )
      .bind(preprintId, version)
      .first<{ version_id: string; status: string }>()
    if (!row) throw new HttpError(404, 'This version has no DOI from Doily')
    if (!(await retryDoi(c.env.DB, row.version_id))) {
      throw new HttpError(
        409,
        'This preprint was purged before its DOI was registered, so there is nothing to send to Crossref.',
      )
    }
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: preprintId,
      actorId: c.get('user').id,
      kind: 'doi_retry',
      data: { version, status: row.status },
    })
    sendDoisSoon(c.env, c.executionCtx, preprintId)
    return c.json({ ok: true })
  })

  /** The checks, inactive ones too, so old decisions can show what they recorded. */
  .get('/checks', async (c) => c.json({ checks: await listChecks(c.env.DB) }))

  .get('/templates', async (c) => {
    const kind = c.req.query('kind')
    const { results } = await c.env.DB.prepare(
      `SELECT id, kind, title, public_reason AS publicReason, body, usage_count AS usageCount
       FROM message_templates WHERE active = 1 AND kind != 'system' ${kind ? 'AND kind = ?' : ''}
       ORDER BY kind, position, usage_count DESC, title`,
    )
      .bind(...(kind ? [kind] : []))
      .all()
    return c.json({ templates: results })
  })

  /**
   * The decision history: every accept, reject, revision request and withdrawal, newest first —
   * OSF's (imported, `data.source = 'osf'`) and the ones made here — from the event log, with
   * the moderator, the message sent and the submitter. `outcome=pending` lists the submissions
   * still waiting on OSF instead (they have no decision yet).
   *
   * Filters: outcome (accepted | rejected | revisions | withdrawn | pending), source (osf |
   * here), year, moderator (an account id: their decisions here and on OSF), q (title or
   * submitter). 50 a page. The response lists the moderators to filter by.
   */
  .get('/decisions', async (c) => {
    const OUTCOMES: Record<string, string[]> = {
      accepted: ['accepted'],
      rejected: ['rejected'],
      declined: ['declined'],
      revisions: ['revisions_requested'],
      withdrawn: ['withdrawn'],
    }
    // Decisions; a submission its author canceled is listed under its own tab only.
    const ALL = Object.values(OUTCOMES).flat()
    const CANCELED = ['canceled']
    const outcome = c.req.query('outcome') ?? ''
    const source = c.req.query('source')
    const text = c.req.query('q')?.trim()
    const year = Number(c.req.query('year'))
    const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1)
    const perPage = 50
    const db = c.env.DB
    const moderator = c.req.query('moderator') || null
    const flag = decisionFlag(c.req.query('flag'))

    const [countsOut, moderators] = await Promise.all([
      decisionCounts(
        db,
        [...ALL, ...CANCELED],
        Number.isInteger(year) && year > 2000 ? year : null,
        source === 'osf' || source === 'here' ? source : undefined,
        moderator,
        flag,
      ),
      db
        .prepare(
          `SELECT u.id, u.name,
             (u.osf_guid IS NOT NULL OR EXISTS (
               SELECT 1 FROM people p WHERE p.user_id = u.id AND p.id LIKE 'osf:%')) AS osfLinked
           FROM users u WHERE u.role IN ('moderator', 'admin') ORDER BY u.name COLLATE NOCASE`,
        )
        .all<{ id: string; name: string; osfLinked: number }>()
        .then((r) => r.results.map((m) => ({ ...m, osfLinked: !!m.osfLinked }))),
    ])

    // Pending on OSF: submissions, not events.
    if (outcome === 'pending') {
      const rows = await db
        .prepare(
          `SELECT s.id, s.title, s.version, s.submitted_at AS at, pe.name AS submitterName,
             pe.osf_created_at AS submitterSince
           FROM submissions s LEFT JOIN people pe ON pe.id = s.submitter_id
           WHERE s.source = 'osf' AND s.state = 'pending' ${flag ? 'AND 0' : ''}
             ${text ? 'AND (s.title LIKE ? OR pe.name LIKE ? OR s.osf_id = ? OR s.osf_id LIKE ?)' : ''}
           ORDER BY s.submitted_at DESC LIMIT ? OFFSET ?`,
        )
        .bind(
          ...(text
            ? [
                containsPattern(text),
                containsPattern(text),
                text.toLowerCase(),
                versionPrefixPattern(text.toLowerCase()),
              ]
            : []),
          perPage,
          (page - 1) * perPage,
        )
        .all<{
          id: string
          title: string
          version: number | null
          at: string
          submitterName: string | null
          submitterSince: string | null
        }>()
      return c.json({
        results: rows.results.map((r) => ({
          id: r.id,
          outcome: 'pending',
          source: 'osf',
          title: r.title,
          version: r.version,
          at: r.at,
          moderatorName: null,
          byAuthor: false,
          message: null,
          submitterName: r.submitterName,
          submitterSince: r.submitterSince,
          link: `/staff/decisions/${r.id}`,
        })),
        total: countsOut.pending,
        page,
        perPage,
        counts: countsOut,
        moderators,
      })
    }

    const states = outcome === 'canceled' ? CANCELED : (OUTCOMES[outcome] ?? ALL)
    const where = [
      'e.to_state IN (SELECT value FROM json_each(?))',
      "e.entity_type IN ('preprint', 'submission')",
      "e.kind != 'osf_edit_comment'",
      // A draft thrown away was never in the queue.
      "NOT (e.to_state = 'canceled' AND e.from_state = 'draft')",
    ]
    const binds: unknown[] = [JSON.stringify(states)]
    if (source === 'osf') where.push("json_extract(e.data, '$.source') = 'osf'")
    if (source === 'here') where.push("json_extract(e.data, '$.source') IS NULL")
    if (Number.isInteger(year) && year > 2000) {
      where.push('e.created_at >= ? AND e.created_at < ?')
      binds.push(`${year}-01-01`, `${year + 1}-01-01`)
    }
    if (moderator) {
      where.push(`e.actor_id IN (${ACCOUNT_ACTORS})`)
      binds.push(moderator, moderator, moderator)
    }
    if (flag) {
      const flagged = flaggedSubmissions(flag)
      where.push(`e.entity_type = 'submission' AND e.entity_id IN (${flagged.sql})`)
      binds.push(...flagged.binds)
    }
    const joins = `
      LEFT JOIN preprints p ON e.entity_type = 'preprint' AND p.id = e.entity_id
      LEFT JOIN submissions s ON e.entity_type = 'submission' AND s.id = e.entity_id
      LEFT JOIN people sp ON sp.id = coalesce(s.submitter_id, p.osf_submitter_id, p.submitter_id)
      LEFT JOIN users su ON su.id = coalesce(s.submitter_id, p.submitter_id)`
    // An id (a preprint's, OSF's version id `nbdwj_v1`, or a submission's) is looked up by the
    // events' entity index: the events of that preprint, and of the submissions it names. Any
    // other text is a title or a name, which needs every decision joined to match on. A bare
    // five-character id is also an ordinary word: searched as a title unless a record has it.
    const idShape = text ? decisionSearchId(text) : null
    let idTerm = idShape ? text!.toLowerCase() : null
    if (idTerm && idShape === 'bare') {
      // On a replica: a miss reads all submissions, as the title search after it reads more.
      const known = await readReplica(c.env)
        .DB.prepare(
          `SELECT 1 FROM preprints WHERE id = ?1
           UNION ALL SELECT 1 FROM submissions WHERE osf_id = ?1 OR osf_id LIKE ?2 LIMIT 1`,
        )
        .bind(idTerm, `${idTerm}_v%`)
        .first()
      if (!known) idTerm = null
    }
    const idSplit = idTerm ? splitVersionedId(idTerm) : null
    const idEvents = idTerm
      ? `(SELECT * FROM events WHERE entity_type = 'preprint' AND entity_id = ?
          UNION ALL
          SELECT * FROM events WHERE entity_type = 'submission' AND entity_id IN (
            SELECT id FROM submissions WHERE id = ? OR osf_id = ? OR osf_id LIKE ?))`
      : ''
    const idBinds = idTerm
      ? [idSplit?.id ?? idTerm, idTerm, idTerm, `${idSplit?.id ?? idTerm}_v%`]
      : []
    const byText = !!text && !idTerm
    if (byText) {
      where.push('(coalesce(s.title, p.title) LIKE ? OR coalesce(su.name, sp.name) LIKE ?)')
      binds.push(containsPattern(text), containsPattern(text))
    }
    const whereSql = where.join(' AND ')
    // A moderator's decisions are a few thousand at most: read them by actor (~40 ms for 10,000),
    // or SQLite walks the entity index across the whole log.
    // The flagged submissions are fewer still, so a flag goes by the entity index instead.
    const fromEvents = flag
      ? 'events e INDEXED BY events_entity_idx'
      : moderator
        ? 'events e INDEXED BY events_actor_idx'
        : 'events e'
    // Without a text filter, choose the page of events first (an index range read) and join only
    // those 50 to their preprints and people; joining all ~32,000 decisions before sorting read
    // 188,000 rows for the first page. A text filter needs the joins to match on.
    // With a text filter the WHERE, order and page go on the outer query, after its own joins: put
    // here, LIMIT came before the outer LEFT JOINs, a syntax error for every search.
    const source_ = idTerm
      ? `${idEvents} e ${joins}`
      : byText
        ? `${fromEvents} ${joins}`
        : `(SELECT * FROM ${flag || moderator ? fromEvents : `events e ${states.length > 1 ? 'INDEXED BY events_created_idx' : ''}`}
          WHERE ${whereSql} ORDER BY e.created_at DESC LIMIT ? OFFSET ?) e ${joins}`
    const outerTail = text
      ? `WHERE ${whereSql} ORDER BY e.created_at DESC LIMIT ? OFFSET ?`
      : 'ORDER BY e.created_at DESC'
    // A title or name search reads every decision: on a replica, so it can't use up the primary's
    // share (four in ten seconds overloaded it on 2026-12-03), and counted only to 1,000.
    const searchDb = byText ? readReplica(c.env).DB : db
    // Without a text filter, the total is one of the outcome counts already in hand (they follow
    // the year and source).
    // The counts take only standing decisions; the list shows the replaced ones too (struck
    // through), so their number goes on top. Few events carry one, read by their own index.
    const byOutcomeOnly = !text
    const replaced = byOutcomeOnly
      ? ((
          await db
            .prepare(
              `SELECT count(*) AS n FROM events e INDEXED BY events_superseded_idx
               WHERE e.superseded_by IS NOT NULL AND ${whereSql}`,
            )
            .bind(...binds)
            .first<{ n: number }>()
        )?.n ?? 0)
      : 0
    const knownTotal = byOutcomeOnly
      ? (outcome in OUTCOMES || outcome === 'canceled' ? [outcome] : Object.keys(OUTCOMES)).reduce(
          (n, k) => n + (countsOut[k] ?? 0),
          replaced,
        )
      : null
    const [rows, counted] = await searchDb.batch([
      searchDb
        .prepare(
          `SELECT e.id, e.entity_type AS entityType, e.entity_id AS entityId, e.to_state AS toState,
             e.kind, e.created_at AS at, e.public_message AS message,
             json_extract(e.data, '$.source') AS source, json_extract(e.data, '$.version') AS dataVersion,
             coalesce(s.title, p.title) AS title, s.version AS subVersion, s.source AS subSource,
             coalesce(su.name, sp.name) AS submitterName, sp.osf_created_at AS submitterSince,
             coalesce(u.name, pe.name) AS moderatorName,
             e.actor_id = coalesce(s.submitter_id, p.osf_submitter_id, p.submitter_id) AS byAuthor,
             json_extract(e.data, '$.changeOf') IS NOT NULL AS isChange,
             s.appeal_state AS appealState,
             (SELECT json_group_array(json_object('id', f.id, 'kind', f.kind, 'value', f.value))
                FROM submission_flags f WHERE f.submission_id = s.id AND f.resolved_at IS NULL) AS flags,
             ch.created_at AS changedAt, ch.private_note AS changeNote, chu.name AS changedByName
           FROM ${source_}
           LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN people pe ON pe.id = e.actor_id
           LEFT JOIN events ch ON ch.id = e.superseded_by LEFT JOIN users chu ON chu.id = ch.actor_id
           ${outerTail}`,
        )
        .bind(...idBinds, ...binds, perPage, (page - 1) * perPage),
      // Without a text filter the count needs no joins.
      ...(knownTotal == null
        ? [
            searchDb
              .prepare(
                idTerm
                  ? `SELECT count(*) AS n FROM ${idEvents} e ${joins} WHERE ${whereSql}`
                  : `SELECT count(*) AS n FROM (SELECT 1 FROM ${fromEvents} ${joins}
                       WHERE ${whereSql} LIMIT 1000)`,
              )
              .bind(...idBinds, ...binds),
          ]
        : []),
    ])
    const total = knownTotal ?? (counted?.results[0] as { n: number } | undefined)?.n ?? 0
    type Row = {
      id: string
      entityType: 'preprint' | 'submission'
      entityId: string
      toState: string
      kind: string
      at: string
      message: string | null
      source: string | null
      dataVersion: number | null
      title: string | null
      subVersion: number | null
      subSource: string | null
      submitterName: string | null
      submitterSince: string | null
      moderatorName: string | null
      byAuthor: number | null
      isChange: number | null
      appealState: schema.AppealState | null
      flags: string
      changedAt: string | null
      changeNote: string | null
      changedByName: string | null
    }
    const OUTCOME_OF: Record<string, string> = {
      accepted: 'accepted',
      rejected: 'rejected',
      declined: 'declined',
      revisions_requested: 'revisions',
      withdrawn: 'withdrawn',
      canceled: 'canceled',
    }
    return c.json({
      results: (rows!.results as Row[]).map((r) => ({
        id: r.id,
        outcome: OUTCOME_OF[r.toState] ?? r.toState,
        source: r.source === 'osf' ? 'osf' : 'here',
        title: r.title,
        version: r.dataVersion ?? r.subVersion,
        at: r.at,
        moderatorName: r.moderatorName,
        // OSF records a withdrawal granted on request under the requesting author.
        byAuthor: !!r.byAuthor,
        // Replaced by a later decision: who changed it, when, and why.
        replaced: r.changedAt ? { at: r.changedAt, by: r.changedByName, note: r.changeNote } : null,
        changed: !!r.isChange,
        flags: JSON.parse(r.flags),
        appeal: r.appealState,
        message: r.message,
        submitterName: r.submitterName,
        submitterSince: r.submitterSince,
        link:
          r.entityType === 'preprint'
            ? `/staff/preprints/${r.entityId}`
            : r.subSource === 'osf'
              ? `/staff/decisions/${r.entityId}`
              : `/staff/submissions/${r.entityId}`,
      })),
      total,
      page,
      perPage,
      counts: countsOut,
      moderators,
    })
  })

  // --- Withdrawals -------------------------------------------------------

  /**
   * Withdrawal requests. `source=native` (default): requests made here, pending first.
   * `source=osf`: OSF's history, newest first, filterable by outcome and text, paged — each with
   * the author's reason and the moderator's message on a decline.
   */
  .get('/withdrawals', async (c) => {
    const source = c.req.query('source') === 'osf' ? 'osf' : 'native'
    const where = ['w.source = ?']
    const binds: unknown[] = [source]
    const state = c.req.query('state')
    if (state && ['pending', 'approved', 'declined'].includes(state)) {
      where.push('w.state = ?')
      binds.push(state)
    }
    const text = c.req.query('q')?.trim()
    if (text) {
      where.push('(p.title LIKE ? OR w.reason LIKE ? OR coalesce(u.name, pe.name) LIKE ?)')
      binds.push(containsPattern(text), containsPattern(text), containsPattern(text))
    }
    const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1)
    const perPage = 50
    const from = `FROM withdrawal_requests w
       LEFT JOIN preprints p ON p.id = w.preprint_id
       LEFT JOIN users u ON u.id = w.requester_id
       LEFT JOIN people pe ON pe.id = w.requester_id
       LEFT JOIN users du ON du.id = w.decided_by
       LEFT JOIN people dpe ON dpe.id = w.decided_by
       WHERE ${where.join(' AND ')}`
    const [rows, total, counts] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT w.id, w.preprint_id AS preprintId, w.reason, w.state, w.source,
           w.created_at AS createdAt, w.decided_at AS decidedAt, p.title, p.state AS preprintState,
           coalesce(u.name, pe.name) AS requesterName, coalesce(du.name, dpe.name) AS decidedByName,
           (SELECT e.public_message FROM events e WHERE e.entity_type = 'withdrawal'
              AND e.entity_id = w.id AND e.kind = 'declined' ORDER BY e.created_at DESC LIMIT 1) AS declineMessage
         ${from}
         ORDER BY ${source === 'native' ? "(w.state = 'pending') DESC, " : ''}w.created_at DESC
         LIMIT ? OFFSET ?`,
      ).bind(...binds, perPage, (page - 1) * perPage),
      c.env.DB.prepare(`SELECT count(*) AS n ${from}`).bind(...binds),
      c.env.DB.prepare(
        `SELECT source, state, count(*) AS n FROM withdrawal_requests GROUP BY source, state`,
      ),
    ])
    return c.json({
      results: rows!.results,
      total: (total!.results[0] as { n: number } | undefined)?.n ?? 0,
      page,
      perPage,
      counts: counts!.results as { source: string; state: string; n: number }[],
    })
  })

  .get('/withdrawals/:id', async (c) => {
    const id = c.req.param('id')
    const w = await c.env.DB.prepare(
      `SELECT w.*, coalesce(u.name, pe.name) AS requester_name, u.email AS requester_email,
         coalesce(du.name, dpe.name) AS decided_by_name
       FROM withdrawal_requests w LEFT JOIN users u ON u.id = w.requester_id
       LEFT JOIN people pe ON pe.id = w.requester_id
       LEFT JOIN users du ON du.id = w.decided_by
       LEFT JOIN people dpe ON dpe.id = w.decided_by WHERE w.id = ?`,
    )
      .bind(id)
      .first<Record<string, string | null>>()
    if (!w) throw new HttpError(404, 'No such withdrawal request')
    const preprint = await getPreprint(c.env, w['preprint_id']!)
    const { results: events } = await c.env.DB.prepare(
      `SELECT e.id, e.kind, e.public_message AS publicMessage, e.private_note AS privateNote,
         e.from_state AS fromState, e.to_state AS toState, e.data, e.created_at AS createdAt,
         ${ACTOR_NAME} AS actorName, e.actor_id AS actorId
       FROM events e ${ACTOR_JOINS}
       WHERE e.entity_type = 'withdrawal' AND e.entity_id = ? ORDER BY e.created_at, e.rowid`,
    )
      .bind(id)
      .all()
    // The preprint's other withdrawal requests and their exchanges, so a repeated request is
    // read with what was said before.
    const { results: others } = await c.env.DB.prepare(
      `SELECT w.id, w.reason, w.state, w.source, w.created_at AS createdAt,
         w.decided_at AS decidedAt, coalesce(u.name, pe.name) AS requesterName
       FROM withdrawal_requests w LEFT JOIN users u ON u.id = w.requester_id
       LEFT JOIN people pe ON pe.id = w.requester_id
       WHERE w.preprint_id = ? AND w.id != ? ORDER BY w.created_at DESC LIMIT 20`,
    )
      .bind(w['preprint_id'], id)
      .all<Record<string, string | null>>()
    const otherEvents = others.length
      ? (
          await c.env.DB.prepare(
            `SELECT e.id, e.entity_id AS requestId, e.kind, e.public_message AS publicMessage,
               e.private_note AS privateNote, e.from_state AS fromState, e.to_state AS toState,
               e.data, e.created_at AS createdAt, ${ACTOR_NAME} AS actorName,
               e.actor_id AS actorId
             FROM events e ${ACTOR_JOINS}
             WHERE e.entity_type = 'withdrawal'
               AND e.entity_id IN (SELECT value FROM json_each(?))
             ORDER BY e.created_at, e.rowid`,
          )
            .bind(JSON.stringify(others.map((o) => o['id'])))
            .all<Record<string, unknown>>()
        ).results
      : []
    return c.json({
      others: others.map((o) => ({
        ...o,
        events: otherEvents.filter((e) => e['requestId'] === o['id']),
      })),
      request: {
        id: w['id'],
        preprintId: w['preprint_id'],
        reason: w['reason'],
        state: w['state'],
        createdAt: w['created_at'],
        decidedAt: w['decided_at'],
        decidedByName: w['decided_by_name'],
        requesterId: w['requester_id'],
        requesterName: w['requester_name'],
        requesterEmail: w['requester_email'],
        source: w['source'],
      },
      preprint,
      events,
    })
  })

  .post('/withdrawals/:id/decision', async (c) => {
    const body = await readBody(c, WithdrawalDecision)
    const id = c.req.param('id')
    const user = c.get('user')
    const w = await c.env.DB.prepare(
      `SELECT w.*, u.email AS requester_email, p.title FROM withdrawal_requests w
       LEFT JOIN users u ON u.id = w.requester_id LEFT JOIN preprints p ON p.id = w.preprint_id
       WHERE w.id = ?`,
    )
      .bind(id)
      .first<{
        id: string
        preprint_id: string
        state: string
        source: string
        requester_email: string | null
        title: string
      }>()
    if (!w) throw new HttpError(404, 'No such withdrawal request')
    if (w.source === 'osf') throw new HttpError(409, 'This request is on OSF and is decided there')
    if (w.state !== 'pending') throw new HttpError(409, 'This request has already been decided')
    if (body.action === 'approve') requireAdmin(c, 'approve a withdrawal')
    if (body.action === 'approve' && !body.publicReason) {
      throw new HttpError(422, 'Enter the public reason shown with the withdrawal')
    }
    const to = body.action === 'approve' ? 'approved' : 'declined'
    // Take the request first; the state guard makes a second moderator's decision lose cleanly.
    // The requester's reason stays on the row, whatever the outcome.
    const res = await c.env.DB.prepare(
      `UPDATE withdrawal_requests SET state = ?, decided_by = ?, decided_at = ?, updated_at = ?
       WHERE id = ? AND state = 'pending'`,
    )
      .bind(to, user.id, now(), now(), id)
      .run()
    if (!res.meta.changes) throw new HttpError(409, 'This request has already been decided')
    if (body.action === 'approve') {
      try {
        await withdrawPreprint(c, w.preprint_id, body.publicReason!, body.removeFiles ?? null)
      } catch (err) {
        await c.env.DB.prepare(
          `UPDATE withdrawal_requests SET state = 'pending', decided_by = NULL, decided_at = NULL,
             updated_at = ? WHERE id = ? AND state = ?`,
        )
          .bind(now(), id, to)
          .run()
        throw err
      }
    }
    const d = db(c)
    await logEvent(d, {
      entityType: 'withdrawal',
      entityId: id,
      actorId: user.id,
      kind: body.action === 'approve' ? 'approved' : 'declined',
      fromState: 'pending',
      toState: to,
      publicMessage: body.message,
      privateNote: nonEmpty(body.privateNote),
      data: { publicReason: body.publicReason ?? null, templateId: body.templateId ?? null },
    })
    if (body.action === 'approve') {
      await logEvent(d, {
        entityType: 'preprint',
        entityId: w.preprint_id,
        actorId: user.id,
        kind: 'withdrawn',
        fromState: 'published',
        toState: 'withdrawn',
        publicMessage: body.publicReason ?? null,
        data: {
          withdrawalRequestId: id,
          byRequest: true,
          filesRemoved: !!body.removeFiles,
          removalCategory: body.removeFiles ?? null,
        },
      })
    }
    await bumpTemplate(c, body.templateId)
    // The decision goes to every author and the requester.
    {
      await notifyPreprintAuthors(
        d,
        c.env,
        w.preprint_id,
        {
          subject:
            body.action === 'approve'
              ? `Withdrawal approved: ${w.title}`
              : `Withdrawal request declined: ${w.title}`,
          body: body.message,
          link: `/preprint/${w.preprint_id}`,
          templateName: `withdrawal:${body.action}`,
        },
        { type: 'withdrawal', id },
        w.requester_email,
      )
    }
    return c.json({ state: to })
  })

  .post('/withdrawals/:id/reply', async (c) => {
    const { message } = await readBody(c, z.object({ message: z.string().trim().min(1).max(5000) }))
    const id = c.req.param('id')
    const w = await c.env.DB.prepare(
      `SELECT w.id, w.preprint_id, w.source, u.email AS requester_email, p.title
       FROM withdrawal_requests w
       LEFT JOIN users u ON u.id = w.requester_id LEFT JOIN preprints p ON p.id = w.preprint_id
       WHERE w.id = ?`,
    )
      .bind(id)
      .first<{
        id: string
        preprint_id: string
        source: string
        requester_email: string | null
        title: string
      }>()
    if (!w) throw new HttpError(404, 'No such withdrawal request')
    if (w.source === 'osf') throw new HttpError(409, 'This request is on OSF. Reply there.')
    const d = db(c)
    await logEvent(d, {
      entityType: 'withdrawal',
      entityId: id,
      actorId: c.get('user').id,
      kind: 'moderator_reply',
      publicMessage: message,
    })
    if (w.requester_email) {
      await notifyOne(
        d,
        c.env,
        w.requester_email,
        {
          subject: `About your withdrawal request: ${w.title}`,
          body: message,
          link: `/my`,
          templateName: 'withdrawal:reply',
        },
        { type: 'withdrawal', id },
      )
    }
    return c.json({ ok: true }, 201)
  })

  /** Internal note on a withdrawal request, moderators only. */
  .post('/withdrawals/:id/comments', async (c) => {
    const { body } = await readBody(c, z.object({ body: z.string().trim().min(1).max(5000) }))
    await logEvent(db(c), {
      entityType: 'withdrawal',
      entityId: c.req.param('id'),
      actorId: c.get('user').id,
      kind: 'comment',
      privateNote: body,
    })
    return c.json({ ok: true }, 201)
  })

  // --- Published preprints -------------------------------------------------

  .get('/preprints/:id', async (c) => {
    const id = c.req.param('id')
    const preprint = await getPreprint(c.env, id)
    if (!preprint) throw new HttpError(404, 'No such preprint')
    const [events, requests, subs, meta, open] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT e.id, e.kind, e.public_message AS publicMessage, e.private_note AS privateNote,
           e.from_state AS fromState, e.to_state AS toState, e.data, e.created_at AS createdAt,
           ${ACTOR_NAME} AS actorName, e.actor_id AS actorId
         FROM events e ${ACTOR_JOINS}
         WHERE e.entity_type = 'preprint' AND e.entity_id = ? ORDER BY e.created_at, e.rowid`,
      ).bind(id),
      c.env.DB.prepare(
        `SELECT w.id, w.state, w.reason, w.source, w.created_at AS createdAt,
           w.decided_at AS decidedAt, coalesce(u.name, pe.name) AS requesterName,
           (SELECT e.public_message FROM events e WHERE e.entity_type = 'withdrawal'
              AND e.entity_id = w.id AND e.kind = 'declined' ORDER BY e.created_at DESC LIMIT 1) AS declineMessage
         FROM withdrawal_requests w LEFT JOIN users u ON u.id = w.requester_id
         LEFT JOIN people pe ON pe.id = w.requester_id
         WHERE w.preprint_id = ? ORDER BY w.created_at DESC`,
      ).bind(id),
      c.env.DB.prepare(
        `SELECT s.id, s.state, s.version, s.title, s.source, s.submitted_at AS submittedAt,
           s.decided_at AS decidedAt,
           (SELECT e.public_message FROM events e WHERE e.entity_type = 'submission'
              AND e.entity_id = s.id AND e.kind IN ('osf_reject', 'reject', 'decline', 'request_revisions')
              ORDER BY e.created_at DESC LIMIT 1) AS decisionMessage
         FROM submissions s WHERE s.preprint_id = ? AND s.state != 'draft' ORDER BY s.created_at DESC`,
      ).bind(id),
      c.env.DB.prepare(
        `SELECT osf_submitter_id, removed_at, removal_category FROM preprints WHERE id = ?`,
      ).bind(id),
      // A new version an author has open but not with the moderators: it holds up any other.
      c.env.DB.prepare(
        `SELECT s.id, s.state, s.created_at AS createdAt, u.name AS startedBy
         FROM submissions s LEFT JOIN users u ON u.id = s.submitter_id
         WHERE s.preprint_id = ? AND s.source = 'native' AND s.state IN ('draft', 'revisions_requested')
         LIMIT 1`,
      ).bind(id),
    ])
    const m = meta!.results[0] as
      | {
          osf_submitter_id: string | null
          removed_at: string | null
          removal_category: string | null
        }
      | undefined
    const osfSubmitter = m?.osf_submitter_id
    return c.json({
      preprint,
      // Staff only: when and why the files were removed, and whether an admin can restore it.
      takedown: {
        filesRemovedAt: m?.removed_at ?? null,
        removalCategory: m?.removal_category ?? null,
        restorable: preprint.state === 'withdrawn' && (await restorable(c.env.DB, id)),
      },
      events: events!.results,
      withdrawalRequests: requests!.results,
      submissions: subs!.results,
      openVersion: open!.results[0] ?? null,
      osfSubmitter: osfSubmitter ? await osfHistory(c.env, osfSubmitter, 'osf-submitter') : null,
    })
  })

  /**
   * Remove the files of a withdrawn preprint that still has them: the page stays, with
   * its banner, and the download and reader go. Admins only; the category is for staff.
   */
  .post('/preprints/:id/remove-files', async (c) => {
    requireAdmin(c, 'remove the files of a preprint')
    const body = await readBody(c, RemoveFiles)
    const id = c.req.param('id')
    const user = c.get('user')
    await removeFiles(c.env.DB, id, body.category)
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'files_removed',
      fromState: 'withdrawn',
      toState: 'withdrawn',
      privateNote: nonEmpty(body.privateNote),
      data: { removalCategory: body.category },
    })
    await purgePreprintPaths(c, id)
    return c.json({ ok: true })
  })

  /**
   * Restore a preprint withdrawn here: published again, its files back if they were removed and
   * not purged, its DOI records sent again without the withdrawn status. Admins only, with a note.
   */
  .post('/preprints/:id/restore', async (c) => {
    requireAdmin(c, 'restore a withdrawn preprint')
    const body = await readBody(c, Restore)
    const id = c.req.param('id')
    const user = c.get('user')
    const hadFilesRemoved = await restorePreprint(c.env.DB, id)
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'restored',
      fromState: 'withdrawn',
      toState: 'published',
      privateNote: body.privateNote,
      data: { filesRestored: hadFilesRemoved },
    })
    await purgePreprintPaths(c, id)
    await markCatalogChanged(c.env.DB)
    sendDoisSoon(c.env, c.executionCtx, id)
    return c.json({ ok: true })
  })

  /**
   * Delete the files of withdrawn preprints whose files were removed here, and clear their
   * content: all, or those removed N+ days ago.
   */
  .post('/removed/purge', async (c) => {
    requireAdmin(c, 'purge withdrawn preprints')
    const body = await readBody(c, Purge)
    const result = await purgeRemoved(c.env, { olderThanDays: body.olderThanDays })
    const d = db(c)
    for (const id of result.preprints) {
      await logEvent(d, {
        entityType: 'preprint',
        entityId: id,
        actorId: c.get('user').id,
        kind: 'purged',
        data: { olderThanDays: body.olderThanDays },
      })
      await purgePreprintPaths(c, id)
    }
    if (result.preprints.length) await markCatalogChanged(c.env.DB)
    return c.json(result)
  })

  /** Purge one withdrawn preprint whose files were removed, from its staff page. */
  .post('/preprints/:id/purge', async (c) => {
    requireAdmin(c, 'purge a withdrawn preprint')
    const id = c.req.param('id')
    const result = await purgeRemoved(c.env, { id })
    if (!result.preprints.length) {
      throw new HttpError(
        409,
        'Only a withdrawn preprint whose files were removed, and not yet purged, can be purged.',
      )
    }
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: c.get('user').id,
      kind: 'purged',
      data: { one: true },
    })
    await purgePreprintPaths(c, id)
    await markCatalogChanged(c.env.DB)
    return c.json(result)
  })

  /** How many withdrawn preprints with files removed here await purging, and the oldest. */
  .get('/removed', async (c) => {
    const row = await c.env.DB.prepare(
      `SELECT count(*) AS waiting, min(removed_at) AS oldest FROM preprints WHERE ${PURGEABLE}`,
    ).first<{ waiting: number; oldest: string | null }>()
    return c.json({ waiting: row?.waiting ?? 0, oldest: row?.oldest ?? null })
  })

  .post('/preprints/:id/withdraw', async (c) => {
    requireAdmin(c, 'withdraw a preprint')
    const body = await readBody(c, Withdraw)
    const id = c.req.param('id')
    const user = c.get('user')
    const preprint = await getPreprint(c.env, id)
    if (!preprint) throw new HttpError(404, 'No such preprint')
    await withdrawPreprint(c, id, body.publicReason, body.removeFiles ?? null)
    const d = db(c)
    await logEvent(d, {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'withdrawn',
      fromState: 'published',
      toState: 'withdrawn',
      publicMessage: body.publicReason,
      privateNote: nonEmpty(body.privateNote),
      data: {
        message: body.message ?? null,
        templateId: body.templateId ?? null,
        byModerator: true,
        filesRemoved: !!body.removeFiles,
        removalCategory: body.removeFiles ?? null,
      },
    })
    await bumpTemplate(c, body.templateId)
    // Close any pending author request for it: the preprint is withdrawn either way.
    await c.env.DB.prepare(
      `UPDATE withdrawal_requests SET state = 'approved', decided_by = ?, decided_at = ?,
         updated_at = ? WHERE preprint_id = ? AND state = 'pending'`,
    )
      .bind(user.id, now(), now(), id)
      .run()
    let notified = 0
    if (body.message) {
      const subId = await latestSubmissionFor(c, id)
      if (subId) {
        notified = await notifyAuthors(d, c.env, subId, {
          subject: `Withdrawn from PsyArXiv: ${preprint.title}`,
          body: body.message,
          link: `/preprint/${id}`,
          templateName: 'withdrawal:moderator',
        })
      }
    }
    return c.json({ ok: true, notified })
  })
