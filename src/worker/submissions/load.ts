/**
 * Loading a submission for its author, and shaping it for the API. Ownership is checked here,
 * once: every author route goes through `loadOwned`, and anything not yours is a 404.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm'

import * as schema from '~/db/schema'
import { splitFullName } from '~/shared/names'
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

export type SubmissionRow = typeof schema.submissions.$inferSelect

export async function loadOwned(d: Db, id: string, userId: string): Promise<SubmissionRow> {
  const [row] = await d
    .select()
    .from(schema.submissions)
    .where(and(eq(schema.submissions.id, id), eq(schema.submissions.submitterId, userId)))
  if (!row) throw new HttpError(404, 'No such submission')
  return row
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
  'canceled',
  'file_uploaded',
  'author_reply',
  'requested',
  'appeal_requested',
  'appeal_denied',
  'appeal_granted',
  ...DECISION_KINDS,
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
      actor: e.actorId == null ? null : e.actorId === authorId ? 'you' : 'a moderator',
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

export async function detail(
  d: Db,
  row: SubmissionRow,
  submitterHasOrcid: boolean,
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
    correspondingWithoutEmail: !authors[correspondingIndex(authors)]?.email?.trim(),
    subjectCount: subjects.length,
    submitterHasOrcid,
    previousLicenseId: preprint?.licenseId,
  })

  return {
    id: row.id,
    state: row.state,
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
      email: a.email,
      orcid: a.orcid,
      affiliation: a.affiliation,
      affiliationRor: a.affiliationRor,
      corresponding: i === correspondingIndex(authors),
      userId: a.userId,
      personId: a.personId,
    })),
    subjects,
    missing,
    lastDecision: await lastDecision(d, row.id),
    submittedAt: row.submittedAt,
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
