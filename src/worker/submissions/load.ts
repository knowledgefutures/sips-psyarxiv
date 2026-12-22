/**
 * Loading a submission for its author, and shaping it for the API. Access is checked here,
 * once: every author route goes through `loadOwned` (to change it: the submitter or a co-author
 * who may edit) or `loadVisible` (to read it: any co-author, once submitted), and anything else
 * is a 404 (access.ts).
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm'

import * as schema from '~/db/schema'
import { splitFullName } from '~/shared/names'
import type { Role } from '~/shared/roles'
import {
  correspondingIndex,
  missingRequirements,
  type PublicDecision,
  type SubmissionDetail,
  type TimelineEntry,
} from '~/shared/submission'
import { readSupplements } from '~/shared/supplements'

import type { Db } from '../db'
import { fileUrl } from '../files'
import { HttpError } from '../http'
import { mayCancelVersion, submissionRole, type SubmissionRole } from './access'
import { shownEmail } from './author-links'

export type SubmissionRow = typeof schema.submissions.$inferSelect

/** A submission this user may change: theirs, or one they are a co-author of with `edit`. */
export async function loadOwned(d: Db, id: string, userId: string): Promise<SubmissionRow> {
  const { row, role } = await loadVisible(d, id, userId)
  if (role === 'view') throw new HttpError(403, 'You can view this submission but not change it.')
  return row
}

/** A submission this user may cancel: one they may change, or another's new version (access.ts). */
export async function loadCancelable(
  d: Db,
  id: string,
  user: { id: string; role: Role },
): Promise<{ row: SubmissionRow; owned: boolean }> {
  try {
    return { row: await loadOwned(d, id, user.id), owned: true }
  } catch (e) {
    const [row] = await d.select().from(schema.submissions).where(eq(schema.submissions.id, id))
    if (!row?.preprintId || row.source !== 'native') throw e
    if (!(await mayCancelVersion(d.$client, user, row.preprintId))) throw e
    return { row, owned: false }
  }
}

/** A submission this user may read, and their role on it. */
export async function loadVisible(
  d: Db,
  id: string,
  userId: string,
): Promise<{ row: SubmissionRow; role: SubmissionRole }> {
  const [row] = await d.select().from(schema.submissions).where(eq(schema.submissions.id, id))
  const role =
    row && row.submitterId === userId
      ? 'submitter'
      : row
        ? await submissionRole(d.$client, userId, id)
        : null
  if (!row || !role) throw new HttpError(404, 'No such submission')
  return { row, role }
}

/** Decisions a moderator takes; their public message is what the author needs to read. */
export const DECISION_KINDS = [
  'accept',
  'accepted',
  'request_revisions',
  'revisions_requested',
  'reject',
  'rejected',
  'decline',
  'declined',
] as const

/**
 * Kinds the author sees on their timeline. Flags, claims and moderator discussion are never
 * shown; any other event is shown only if it carries a public message.
 */
const AUTHOR_KINDS = new Set([
  'created',
  'version_started',
  'submitted',
  'resubmitted',
  'retracted',
  'canceled',
  'file_uploaded',
  'author_reply',
  'requested',
  'appeal_requested',
  'appeal_denied',
  'appeal_granted',
  ...DECISION_KINDS,
])

/** Steps only authors take, so by anyone else they were a co-author's, not a moderator's. */
const AUTHOR_STEPS = new Set([
  'created',
  'version_started',
  'submitted',
  'resubmitted',
  'retracted',
  'canceled',
  'file_uploaded',
])

export async function timeline(
  d: Db,
  entityType: schema.EventEntity,
  entityId: string,
  authorId: string,
): Promise<TimelineEntry[]> {
  const rows = await d
    .select()
    .from(schema.events)
    .where(and(eq(schema.events.entityType, entityType), eq(schema.events.entityId, entityId)))
    .orderBy(asc(schema.events.createdAt))
  return rows
    .filter(
      (e) => AUTHOR_KINDS.has(e.kind) || e.publicMessage || (e.toState && e.actorId !== authorId),
    )
    .map((e) => ({
      kind: e.kind,
      at: e.createdAt,
      actor:
        e.actorId === authorId
          ? 'you'
          : e.actorId == null || AUTHOR_STEPS.has(e.kind)
            ? null
            : 'a moderator',
      toState: e.toState,
      // The author's own appeal carries their reason (submissions/appeal.ts).
      message:
        e.publicMessage ??
        (e.kind === 'appeal_requested' && typeof e.data?.['reason'] === 'string'
          ? e.data['reason']
          : null),
      // A decision changed later (shared/decision-change.ts).
      ...(e.supersededBy ? { replaced: true } : {}),
    }))
}

export async function lastDecision(d: Db, submissionId: string): Promise<PublicDecision | null> {
  const [e] = await d
    .select()
    .from(schema.events)
    .where(
      and(
        eq(schema.events.entityType, 'submission'),
        eq(schema.events.entityId, submissionId),
        // By the state it moved to, so it doesn't depend on what the moderation side names
        // its event kinds.
        inArray(schema.events.toState, ['accepted', 'revisions_requested', 'rejected', 'declined']),
      ),
    )
    .orderBy(desc(schema.events.createdAt))
    .limit(1)
  return e ? { kind: e.kind, toState: e.toState, message: e.publicMessage, at: e.createdAt } : null
}

/** The decisions `lastDecision` reads: by the state each moved to. */
const DECISION_STATES = ['accepted', 'revisions_requested', 'rejected', 'declined']

/**
 * `lastDecision` for many submissions in one statement (My preprints lists them all): the
 * newest decision event per submission, its ids as one JSON parameter.
 */
export async function lastDecisions(
  db: D1Database,
  submissionIds: string[],
): Promise<Map<string, PublicDecision>> {
  const out = new Map<string, PublicDecision>()
  if (!submissionIds.length) return out
  const { results } = await db
    .prepare(
      `SELECT entity_id AS id, kind, to_state AS toState, public_message AS message, created_at AS at
       FROM (SELECT e.entity_id, e.kind, e.to_state, e.public_message, e.created_at,
               ROW_NUMBER() OVER (PARTITION BY e.entity_id ORDER BY e.created_at DESC) AS n
             FROM events e
             WHERE e.entity_type = 'submission'
               AND e.entity_id IN (SELECT value FROM json_each(?1))
               AND e.to_state IN (SELECT value FROM json_each(?2)))
       WHERE n = 1`,
    )
    .bind(JSON.stringify(submissionIds), JSON.stringify(DECISION_STATES))
    .all<PublicDecision & { id: string }>()
  for (const { id, ...decision } of results) out.set(id, decision)
  return out
}

export async function detail(
  d: Db,
  row: SubmissionRow,
  reader: { id: string; hasOrcid: boolean },
  myRole: SubmissionRole = 'submitter',
): Promise<SubmissionDetail> {
  const authors = await d
    .select()
    .from(schema.submissionAuthors)
    .where(eq(schema.submissionAuthors.submissionId, row.id))
    .orderBy(asc(schema.submissionAuthors.position))
  const subjects = await d
    .select({ id: schema.subjects.id, name: schema.subjects.name })
    .from(schema.submissionSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.submissionSubjects.subjectId))
    .where(eq(schema.submissionSubjects.submissionId, row.id))
  let preprint: SubmissionDetail['preprint'] = null
  if (row.preprintId) {
    const [p] = await d
      .select({
        id: schema.preprints.id,
        title: schema.preprints.title,
        currentVersion: schema.preprints.currentVersion,
        licenseId: schema.preprints.licenseId,
      })
      .from(schema.preprints)
      .where(eq(schema.preprints.id, row.preprintId))
    preprint = p ?? null
  }

  const missing = missingRequirements({
    title: row.title,
    abstract: row.abstract,
    fileHash: row.fileHash,
    licenseId: row.licenseId,
    hasCoi: row.hasCoi,
    coiStatement: row.coiStatement,
    dataStatus: row.dataStatus,
    dataLinks: row.dataLinks,
    preregStatus: row.preregStatus,
    preregLinks: row.preregLinks,
    materialsStatus: row.materialsStatus,
    materialsLinks: row.materialsLinks,
    authorCount: authors.length,
    authorsWithoutEmail: authors.filter((a) => !a.email?.trim()).length,
    subjectCount: subjects.length,
    submitterHasOrcid: reader.hasOrcid,
    previousLicenseId: preprint?.licenseId,
  })

  return {
    id: row.id,
    state: row.state,
    myRole,
    submitterId: row.submitterId,
    version: row.version,
    preprintId: row.preprintId,
    preprint,
    title: row.title,
    abstract: row.abstract,
    licenseId: row.licenseId,
    hasCoi: row.hasCoi,
    coiStatement: row.coiStatement,
    dataStatus: row.dataStatus,
    dataLinks: row.dataLinks,
    preregStatus: row.preregStatus,
    preregLinks: row.preregLinks,
    materialsStatus: row.materialsStatus,
    materialsLinks: row.materialsLinks,
    supplementLinks: readSupplements(row.supplementLinks),
    tags: row.tags,
    language: row.language,
    publicationDoi: row.publicationDoi,
    changeNote: row.changeNote,
    file:
      row.fileHash && row.fileName
        ? {
            hash: row.fileHash,
            name: row.fileName,
            size: row.fileSize ?? 0,
            mime: row.fileMime ?? 'application/octet-stream',
            url: fileUrl(row.fileHash, row.fileName),
          }
        : null,
    authors: authors.map((a, i) => ({
      name: a.name,
      ...nameFields(a),
      ...shownEmail(a, reader.id),
      orcid: a.orcid,
      affiliation: a.affiliation,
      affiliationRor: a.affiliationRor,
      corresponding: i === correspondingIndex(authors),
      access: a.access,
      userId: a.userId,
      personId: a.personId,
    })),
    subjects,
    missing,
    lastDecision: await lastDecision(d, row.id),
    submittedAt: row.submittedAt,
    declaredAt: row.declaredAt,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** Stored parts, or for a row saved before the form asked, the split for the author to check. */
function nameFields(a: { name: string; givenName: string | null; familyName: string | null }) {
  if (a.familyName) return { givenName: a.givenName, familyName: a.familyName, splitFrom: null }
  const s = splitFullName(a.name)
  return {
    givenName: s?.givenName ?? null,
    familyName: s?.familyName ?? a.name,
    splitFrom: s?.guessed ? a.name : null,
  }
}

/** Submissions still in play for a preprint: only one new version may be open at a time. */
export async function openSubmissionFor(d: Db, preprintId: string): Promise<SubmissionRow | null> {
  const [row] = await d
    .select()
    .from(schema.submissions)
    .where(
      and(
        eq(schema.submissions.preprintId, preprintId),
        inArray(schema.submissions.state, ['draft', 'pending', 'revisions_requested']),
      ),
    )
    .limit(1)
  return row ?? null
}
