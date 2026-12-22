/**
 * Author side: drafts, files, submit, versions, withdrawal requests. Everything here is the
 * signed-in author's own; anything else is a 404 (see submissions/load.ts).
 *
 * State changes go through `canTake()` from src/shared/workflow.ts, and every one is an
 * `events` row. What the author sees of that log is `timeline()`: their own actions and the
 * moderators' public messages, never private notes or who the moderator was.
 */
import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { MAX_STATEMENTS } from '~/shared/declarations'
import {
  isOldDocument,
  matchesType,
  UPLOAD_MISMATCH,
  UPLOAD_REFUSED,
  UPLOAD_TYPES,
  uploadType,
} from '~/shared/documents'
import { cleanKeywords } from '~/shared/keywords'
import { joinName } from '~/shared/names'
import { normalizeOrcid } from '~/shared/orcid'
import { atLeast } from '~/shared/roles'
import {
  correspondingIndex,
  LANGUAGE_CODES,
  licenseAllowedAfter,
  subjectSaveProblem,
  type MyPreprintRow,
  type PreprintPeopleList,
  type MySubmissionRow,
  type OsfClaimNotice,
  type WithdrawalThread,
} from '~/shared/submission'
import { MAX_SUPPLEMENTS, SUPPLEMENT_LABELS } from '~/shared/supplements'
import { canTake, type SubmissionAction } from '~/shared/workflow'

import { catalogPathsFor, edgeCachedJson, POLICIES, purge } from '../cache'
import { markCatalogChanged } from '../catalog/aggregates'
import { indexPreprint } from '../catalog/fts'
import { jsonList } from '../d1'
import { db, type Db } from '../db'
import { markDoisStale, requestBaseDoi, sendDoisSoon } from '../dois/sync'
import type { AppEnv, UserRow } from '../env'
import { logEvent } from '../events'
import { MAX_UPLOAD_BYTES, putFile } from '../files'
import { HttpError, now, readBody } from '../http'
import { requireUser } from '../middleware'
import { notifyAddresses, notifyPreprintAuthors, receiptAddresses, systemNotice } from '../notify'
import { claimFromAccount } from '../osf-claim'
import { spreadOrcid } from '../published-orcid'
import {
  authorView,
  COAUTHOR_SUBMISSIONS,
  MANAGES,
  managesPreprint,
  MY_PREPRINTS_WHERE,
  MY_ROLE,
  preprintRole,
} from '../submissions/access'
import {
  appealFor,
  copyForResubmission,
  loadMine,
  requestAppeal,
  ruleFor,
} from '../submissions/appeal'
import { authorLinks } from '../submissions/author-links'
import { claimAuthorRows, preprintPeople, setPreprintAccess } from '../submissions/coauthors'
import { checkDeclarations, currentDeclarations } from '../submissions/declarations'
import { editable, editBatch, NOT_EDITABLE } from '../submissions/editable'
import {
  checkDailyLimit,
  checkDraftLimit,
  finishUpload,
  startUpload,
  verifyTurnstile,
} from '../submissions/limits'
import {
  detail,
  lastDecisions,
  loadCancelable,
  loadOwned,
  loadVisible,
  openSubmissionFor,
  timeline,
  type SubmissionRow,
} from '../submissions/load'
import { carryCurrentFile, startNewVersion } from '../submissions/new-version'
import { accountEmailsOf, accountOrcids, fillOwnOrcid } from '../submissions/orcid'
import { searchOrcid } from '../submissions/orcid-search'
import { orcidAuthor, searchPeople } from '../submissions/people'
import { matchRor, ROR_ID, searchRor } from '../submissions/ror'

const assertion = z.enum(schema.ASSERTION_STATES).nullable()
const links = z
  .array(
    z
      .url({ protocol: /^https?$/, error: 'Each link must be a full URL, starting with https://' })
      .max(500),
  )
  .max(20)

const PatchBody = z.object({
  title: z.string().max(500).optional(),
  abstract: z.string().max(10_000).optional(),
  licenseId: z.string().nullable().optional(),
  hasCoi: z.boolean().nullable().optional(),
  coiStatement: z.string().max(5000).nullable().optional(),
  dataStatus: assertion.optional(),
  dataLinks: links.optional(),
  preregStatus: assertion.optional(),
  preregLinks: links.optional(),
  materialsStatus: assertion.optional(),
  materialsLinks: links.optional(),
  supplementLinks: z
    .array(
      z.object({
        label: z.enum(SUPPLEMENT_LABELS),
        url: z
          .url({
            protocol: /^https?$/,
            error: 'Each link must be a full URL, starting with https://',
          })
          .max(500),
      }),
    )
    .max(MAX_SUPPLEMENTS)
    .optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(20).transform(cleanKeywords).optional(),
  language: z.string().optional(),
  publicationDoi: z.string().max(200).nullable().optional(),
  changeNote: z.string().max(5000).nullable().optional(),
})

const AuthorsBody = z.object({
  authors: z
    .array(
      z.object({
        givenName: z.string().trim().max(200, 'Shorten the given names').nullable().optional(),
        familyName: z.string().trim().max(200, 'Shorten the family name').nullable().optional(),
        // Sent alone by a page loaded before the form asked for the two names.
        name: z.string().trim().max(300).optional(),
        email: z
          .email('Check the email addresses')
          .max(300)
          .nullable()
          .optional()
          .or(z.literal('')),
        orcid: z.string().max(60).nullable().optional(),
        affiliation: z.string().max(300).nullable().optional(),
        corresponding: z.boolean().optional(),
        // What a co-author may do; the submitter's row ignores it.
        access: z.enum(schema.AUTHOR_ACCESS).optional(),
        // The account an entry was tied to, sent back so it stays tied; only one the list had.
        userId: z.string().max(64).nullable().optional(),
        affiliationRor: z
          .string()
          .regex(ROR_ID, 'Unknown ROR id')
          .nullable()
          .optional()
          .or(z.literal('')),
      }),
    )
    .min(1, 'List at least one author')
    .max(500),
})

// Over MAX_SUBJECTS only while shrinking an imported list (`subjectSaveProblem`); 50 is a sanity cap.
const SubjectsBody = z.object({ subjectIds: z.array(z.string()).max(50) })

const DeclarationAnswersBody = z.object({
  setId: z.string().max(100),
  answers: z.array(z.boolean()).max(MAX_STATEMENTS),
})

const KeywordsBody = z.object({
  keywords: z.array(z.string().trim().min(1).max(80)).max(20),
})

/**
 * `version`: a new version of that preprint, starting from its current manuscript; every change
 * to the paper is a new version. `correction` is accepted from old links and ignored.
 */
const CreateBody = z.object({ version: z.string().optional(), correction: z.boolean().optional() })

const WithdrawalBody = z.object({
  preprintId: z.string().min(1),
  reason: z.string().trim().min(10, 'Please explain the reason in a sentence or two').max(5000),
})

const ReplyBody = z.object({ message: z.string().trim().min(1).max(5000) })

const PublicationDoiBody = z.object({ publicationDoi: z.string().max(200).nullable() })

const AccessBody = z.object({
  people: z
    .array(z.object({ id: z.string().max(100), access: z.enum(schema.AUTHOR_ACCESS) }))
    .max(500),
})

/** `10.1037/xyz`, also accepting a pasted https://doi.org/ link. */
function normalizeDoi(raw: string | null | undefined): string | null {
  const v = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
  if (!v) return null
  if (!/^10\.\d{4,9}\/\S+$/.test(v))
    throw new HttpError(422, 'The publication DOI is not valid. Use the form 10.1037/abc0000123.')
  return v
}

/** The newest OSF claim on this account that found preprints, for My preprints' notice. */
async function lastOsfClaim(db: D1Database, userId: string): Promise<OsfClaimNotice | null> {
  const row = await db
    .prepare(
      `SELECT id, created_at AS at, json_extract(data, '$.preprints') AS preprints FROM events
       WHERE entity_type = 'user' AND entity_id = ? AND kind = 'osf.claimed'
         AND json_extract(data, '$.preprints') > 0
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(userId)
    .first<OsfClaimNotice>()
  return row ?? null
}

function requireEditable(row: SubmissionRow) {
  if (!canTake('edit', row.state)) throw new HttpError(409, NOT_EDITABLE)
}

/**
 * Submitting needs a verified ORCID: one the person signed in to ORCID with, connected on KF
 *. A typed iD is not enough. Sign-in itself never needs one.
 */
function hasOrcid(user: UserRow) {
  return !!user.orcid && user.orcidVerified
}

async function respond(c: Context<AppEnv>, d: Db, id: string) {
  const user = c.get('user')
  const { row, role } = await visible(c, d, id)
  return c.json(await detail(d, row, { id: user.id, hasOrcid: hasOrcid(user) }, role))
}

/**
 * A submission this user may read. A co-author arriving from the email about it, before their
 * rows know their account, has them claimed first (coauthors.ts).
 */
async function visible(c: Context<AppEnv>, d: Db, id: string) {
  const user = c.get('user')
  try {
    return await loadVisible(d, id, user.id)
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 404) throw e
    if (!(await claimAuthorRows(c.env.DB, user, ownEmailVerified(c)))) throw e
    return loadVisible(d, id, user.id)
  }
}

/**
 * Whether the address on `user` is one KF Auth verified for the person making this request. Not
 * so while an admin views as someone else: the session is the admin's, and viewing changes
 * nothing, so it must not claim co-author rows for the person viewed.
 */
function ownEmailVerified(c: Context<AppEnv>): boolean {
  return !c.get('viewer') && !!c.get('session')?.emailVerified
}

/** Move a submission along the state machine, or say why not. */
async function transition(
  c: Context<AppEnv>,
  action: SubmissionAction,
  kind: string,
): Promise<Response> {
  const d = db(c)
  const user = c.get('user')
  const id = c.req.param('id') ?? ''
  const { row, owned } =
    action === 'cancel'
      ? await loadCancelable(d, id, user)
      : { row: await loadOwned(d, id, user.id), owned: true }
  if (!canTake(action, row.state)) {
    throw new HttpError(
      409,
      `This submission is ${row.state.replace('_', ' ')} and cannot be ${kind} now.`,
    )
  }

  const patch: Partial<typeof schema.submissions.$inferInsert> = { updatedAt: now() }
  let declared: { id: string; version: number } | null = null
  if (action === 'submit' || action === 'resubmit') {
    const body = (await c.req.json().catch(() => ({}))) as {
      turnstileToken?: string
      declarations?: unknown
    }
    const full = await detail(d, row, { id: user.id, hasOrcid: hasOrcid(user) })
    if (full.missing.length) {
      const orcid = full.missing.find((m) => m.key === 'orcid')
      throw new HttpError(
        422,
        orcid
          ? 'Connect your ORCID iD to submit: sign in to ORCID from the Authors step.'
          : `Before submitting: ${full.missing.map((m) => m.label.toLowerCase()).join('; ')}.`,
        { missing: full.missing, ...(orcid ? { hint: '/account' } : {}) },
      )
    }
    if (action === 'submit') {
      // New submissions and versions go in as .docx or PDF (or Markdown, text): a .doc or .odt
      // uploaded before that rule, or carried from an earlier version, is replaced first.
      if (row.fileHash && isOldDocument(row.fileMime, row.fileName)) {
        throw new HttpError(422, UPLOAD_REFUSED)
      }
      // Bot deterrents: a daily cap per account, and Turnstile when it is set up.
      await checkDailyLimit(c.env, user, row.submitterId)
      await verifyTurnstile(c.env, body.turnstileToken, c.req.header('CF-Connecting-IP'))
    }
    if (row.preprintId) {
      // Whoever started it, not whoever presses the button: a co-author with edit access to the
      // new version may send it for them.
      if (!(await managesPreprint(c.env.DB, row.submitterId, row.preprintId))) {
        throw new HttpError(
          403,
          'The author who started this version can no longer update the preprint.',
        )
      }
      const [p] = await d
        .select()
        .from(schema.preprints)
        .where(eq(schema.preprints.id, row.preprintId))
      if (!p || p.state !== 'published') {
        throw new HttpError(409, 'The preprint this version belongs to is no longer published.')
      }
      patch.version = p.currentVersion + 1
    } else {
      patch.version = 1
    }
    // Confirmed again on every submit and resubmit, against the current wording.
    const answers = DeclarationAnswersBody.safeParse(body.declarations)
    declared = await checkDeclarations(c.env.DB, answers.success ? answers.data : undefined)
    patch.declarationSetId = declared.id
    patch.declaredAt = now()
    patch.declaredBy = user.id
    patch.submittedAt = now()
    patch.claimedBy = null
    patch.claimedAt = null
    if (user.orcid) await fillOwnOrcid(c.env.DB, user.id, user.orcid, row.id)
  }
  if (action === 'retract') {
    // Out of the queue, and out of any moderator's hands.
    patch.claimedBy = null
    patch.claimedAt = null
  }
  const to = action === 'cancel' ? 'canceled' : action === 'retract' ? 'draft' : 'pending'
  patch.state = to

  // Only from the state it was read in, as moderators' decisions are: a retract or cancel that
  // read `pending` a moment before an accept would otherwise undo the accept, and a second
  // click on Submit would submit, and notify, twice.
  const moved = await d
    .update(schema.submissions)
    .set(patch)
    .where(and(eq(schema.submissions.id, row.id), eq(schema.submissions.state, row.state)))
    .returning({ id: schema.submissions.id })
  if (!moved.length) {
    throw new HttpError(409, 'This submission has changed since the page loaded. Reload to see it.')
  }
  await logEvent(d, {
    entityType: 'submission',
    entityId: row.id,
    actorId: user.id,
    kind,
    fromState: row.state,
    toState: to,
    ...(owned
      ? {}
      : {
          publicMessage: `This new version was canceled by ${atLeast(user.role, 'moderator') ? 'a moderator' : user.name}.`,
        }),
    data:
      patch.version || declared
        ? {
            ...(patch.version ? { version: patch.version } : {}),
            ...(declared ? { declarations: declared.version } : {}),
          }
        : null,
  })

  if (action === 'submit' || action === 'resubmit') {
    const title = row.title.trim()
    const isVersion = !!row.preprintId
    const vars = { title, submitterName: user.name, version: String(patch.version ?? '') }
    const id =
      action === 'resubmit'
        ? 'sys-resubmission-received'
        : isVersion
          ? 'sys-version-received'
          : 'sys-submission-received'
    const { to: recipients, held } = await receiptAddresses(c.env.DB, row.id, action, user.email)
    await notifyAddresses(
      d,
      c.env,
      row.id,
      recipients,
      await systemNotice(
        d,
        id,
        vars,
        {
          subject: `${action === 'resubmit' ? 'Resubmitted' : 'Received'}: ${title}`,
          body: `${user.name} ${action === 'resubmit' ? 'resubmitted' : 'submitted'} "${title}"${isVersion ? ` as version ${patch.version}` : ''} to PsyArXiv, listing you as an author. A volunteer moderator will review it, usually within 24 to 72 hours. The decision will be emailed to the submitter and the corresponding author.`,
        },
        `/my/${row.id}`,
      ),
      held,
    )
  }
  return owned ? respond(c, d, row.id) : c.json({ id: row.id, state: to })
}

export const submissionRoutes = new Hono<AppEnv>()
  .use('*', requireUser)

  // --- Mine -------------------------------------------------------------------

  .get('/', async (c) => {
    const d = db(c)
    const user = c.get('user')
    // Rows other submitters listed this person on, by their verified email (coauthors.ts).
    await claimAuthorRows(c.env.DB, user, ownEmailVerified(c))
    // OSF people imported since this account signed in (a later import, the sync) become theirs,
    // so their OSF history, rejections included, is listed below without signing in again.
    const claimed = await claimFromAccount(c.env.DB, user.id)
    if (claimed?.people.length) {
      await spreadOrcid(c.env, user.id).catch((e) => console.error('[orcid] spread failed', e))
    }
    const { results: coauthored } = await c.env.DB.prepare(COAUTHOR_SUBMISSIONS)
      .bind(user.id)
      .all<{ id: string; role: 'edit' | 'view' }>()
    const coauthorRole = new Map(coauthored.map((r) => [r.id, r.role]))
    // Theirs, those they are a co-author of, and the OSF-era ones (`osf:<guid>` submitters)
    // of the OSF people claimed by this account (src/worker/osf-claim.ts).
    const subs = await d
      .select()
      .from(schema.submissions)
      .where(
        or(
          eq(schema.submissions.submitterId, user.id),
          // One JSON parameter, not one per id: D1 binds at most 100 a statement, and past that
          // this list answered 500 for good.
          sql`${schema.submissions.id} IN (SELECT value FROM json_each(${JSON.stringify([...coauthorRole.keys()])}))`,
          inArray(
            schema.submissions.submitterId,
            d
              .select({ id: schema.people.id })
              .from(schema.people)
              .where(and(eq(schema.people.userId, user.id), like(schema.people.id, 'osf:%'))),
          ),
        ),
      )
      .orderBy(desc(schema.submissions.updatedAt))
    // Every decision in one statement: one a submission cost a round trip each, in turn.
    const decisions = await lastDecisions(
      c.env.DB,
      subs.filter((s) => s.state !== 'draft').map((s) => s.id),
    )
    const submissions: MySubmissionRow[] = []
    for (const s of subs) {
      submissions.push({
        id: s.id,
        state: s.state,
        title: s.title,
        version: s.version,
        preprintId: s.preprintId,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        submittedAt: s.submittedAt,
        decidedAt: s.decidedAt,
        lastMessage: decisions.get(s.id) ?? null,
        source: s.source,
        // OSF history is listed only for the user's own OSF account, so they submitted it.
        role:
          s.submitterId === user.id || s.source === 'osf'
            ? 'submitter'
            : (coauthorRole.get(s.id) ?? 'view'),
      })
    }

    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.title, p.state, p.source, p.current_version AS currentVersion,
         p.publication_doi AS publicationDoi, p.tags, p.first_posted_at AS firstPostedAt, p.version_posted_at AS versionPostedAt,
         (SELECT v.doi FROM preprint_versions v WHERE v.preprint_id = p.id AND v.version = p.current_version) AS doi,
         (SELECT s.id FROM submissions s WHERE s.preprint_id = p.id
            AND s.state IN ('draft', 'pending', 'revisions_requested') LIMIT 1) AS openSubmissionId,
         (SELECT s.submitter_id = ?1 OR EXISTS (SELECT 1 FROM submission_authors sa
              WHERE sa.submission_id = s.id AND sa.user_id = ?1 AND sa.access = 'edit')
            FROM submissions s WHERE s.preprint_id = p.id
            AND s.state IN ('draft', 'pending', 'revisions_requested') LIMIT 1) AS openSubmissionMine,
         (SELECT u.name FROM submissions s JOIN users u ON u.id = s.submitter_id
            WHERE s.preprint_id = p.id
            AND s.state IN ('draft', 'pending', 'revisions_requested') LIMIT 1) AS openSubmissionBy,
         (SELECT json_object('id', w.id, 'state', w.state, 'createdAt', w.created_at,
            'mine', w.requester_id = ?1)
            FROM withdrawal_requests w WHERE w.preprint_id = p.id
            ORDER BY w.created_at DESC LIMIT 1) AS withdrawal,
         (SELECT count(*) FROM submission_authors sa WHERE sa.submission_id = (
            SELECT s.id FROM submissions s WHERE s.preprint_id = p.id AND s.state = 'accepted'
              AND s.source = 'native' ORDER BY s.version DESC LIMIT 1)) AS nativeAuthors,
         (SELECT count(*) FROM preprint_permissions pp WHERE pp.preprint_id = p.id) AS osfPeople,
         ${MY_ROLE} AS role
       FROM preprints p WHERE ${MY_PREPRINTS_WHERE} ORDER BY p.version_posted_at DESC`,
    )
      .bind(user.id)
      .all<
        Omit<MyPreprintRow, 'withdrawal' | 'tags' | 'managesAccess'> & {
          withdrawal: string | null
          tags: string | null
          nativeAuthors: number
          osfPeople: number
        }
      >()
    const preprints: MyPreprintRow[] = results.map(({ nativeAuthors, osfPeople, ...r }) => {
      const w = r.withdrawal ? JSON.parse(r.withdrawal) : null
      // Manage co-author access shows only where this user can change someone's access: the
      // authors of a version made here, or an OSF-era preprint's contributors for its admins.
      const managesAccess =
        r.state === 'published' &&
        !!r.role &&
        MANAGES.includes(r.role) &&
        (nativeAuthors > 0
          ? nativeAuthors > 1 || osfPeople > 1
          : (r.role === 'submitter' || r.role === 'admin') && osfPeople > 1)
      return {
        ...r,
        managesAccess,
        tags: jsonList(r.tags),
        openSubmissionMine: !!r.openSubmissionMine,
        withdrawal: w ? { ...w, mine: !!w.mine } : null,
      }
    })
    return c.json({ submissions, preprints, osfClaim: await lastOsfClaim(c.env.DB, user.id) })
  })

  // The viewer as an author of one preprint, for the bar on its public page. Asked only by a
  // signed-in reader's browser, so the cached public page costs anonymous readers nothing.
  .get('/preprints/:id/author', async (c) =>
    c.json(await authorView(c.env.DB, c.get('user').id, c.req.param('id'))),
  )

  // --- Co-authors' access to a posted preprint ------------------

  // Who has access and what each may do. A preprint with a version made here: the authors of its
  // latest version and any other OSF contributors, which its submitter and co-authors who can
  // edit change. One from OSF only: its OSF contributors, which only its admins (and a submitter, once claimed) change.
  .get('/preprints/:id/people', async (c) => {
    const user = c.get('user')
    return c.json(await peopleList(c.env.DB, user.id, c.req.param('id')))
  })

  .put('/preprints/:id/people', async (c) => {
    const user = c.get('user')
    const id = c.req.param('id')
    const list = await peopleList(c.env.DB, user.id, id)
    if (!list.canChange)
      throw new HttpError(403, 'Only an admin of this preprint can change access.')
    const { people } = await readBody(c, AccessBody)
    const after = await setPreprintAccess(c.env.DB, id, people, user)
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'access_changed',
      data: { people, source: list.source },
    })
    return c.json({ ...list, people: after } satisfies PreprintPeopleList)
  })

  // --- The journal DOI of a posted preprint --------------------------------------

  // Added or changed by the submitter without moderation, since it only points at the article
  // the preprint became; moderators can correct it. Logged, so a change can be traced.
  .put('/preprints/:id/publication-doi', async (c) => {
    const user = c.get('user')
    const body = await readBody(c, PublicationDoiBody)
    const id = c.req.param('id')
    const p = await c.env.DB.prepare(
      `SELECT submitter_id AS submitterId, publication_doi AS publicationDoi, source, state,
         purged_at IS NOT NULL AS purged
       FROM preprints WHERE id = ?`,
    )
      .bind(id)
      .first<{
        submitterId: string | null
        publicationDoi: string | null
        source: string
        state: string
        purged: number
      }>()
    const mayEdit =
      p && (atLeast(user.role, 'moderator') || (await managesPreprint(c.env.DB, user.id, id)))
    if (!mayEdit) throw new HttpError(404, 'No such preprint of yours')
    const doi = normalizeDoi(body.publicationDoi)
    if (doi === p.publicationDoi) return c.json({ publicationDoi: doi })
    const stamp = now()
    await c.env.DB.prepare(
      'UPDATE preprints SET publication_doi = ?, modified_at = ?, updated_at = ? WHERE id = ?',
    )
      .bind(doi, stamp, stamp, id)
      .run()
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'publication_doi_changed',
      data: { from: p.publicationDoi, to: doi },
    })
    await purge(c.env, catalogPathsFor(id))
    await markCatalogChanged(c.env.DB)
    // Each DOI record carries the article as `isPreprintOf`. An edit gives the preprint its base
    // DOI if it has none yet (`series`), and its versions their `_v<n>` ones.
    if (!p.purged) {
      const base = requestBaseDoi(c.env.DB, c.env, { preprintId: id, fromOsf: p.source === 'osf' })
      if (base.length) await c.env.DB.batch(base)
    }
    // An OSF-era DOI held for a journal DOI doi.org didn't know (tools/single-flow/journals.ts)
    // goes again with the corrected one.
    await c.env.DB.prepare(
      `UPDATE version_dois SET hold = NULL WHERE preprint_id = ? AND hold = 'journal_doi'`,
    )
      .bind(id)
      .run()
    if (await markDoisStale(c.env.DB, id)) sendDoisSoon(c.env, c.executionCtx, id)
    return c.json({ publicationDoi: doi })
  })

  // --- Keywords of a posted preprint ----------------------------------------------

  // Like the journal DOI, keywords sit around the paper rather than in it: whoever may
  // update the preprint changes them without a new version. They go on the preprint, its current
  // version, any open new version, and the search index. Logged, so a change can be traced.
  .put('/preprints/:id/keywords', async (c) => {
    const user = c.get('user')
    const { keywords } = await readBody(c, KeywordsBody)
    const id = c.req.param('id')
    const p = await c.env.DB.prepare(
      `SELECT seq, tags, state, current_version AS currentVersion FROM preprints WHERE id = ?`,
    )
      .bind(id)
      .first<{ seq: number; tags: string | null; state: string; currentVersion: number }>()
    const mayEdit =
      p && (atLeast(user.role, 'moderator') || (await managesPreprint(c.env.DB, user.id, id)))
    if (!mayEdit) throw new HttpError(404, 'No such preprint of yours')
    if (p.state !== 'published') throw new HttpError(409, 'A withdrawn preprint cannot be changed.')
    const next = cleanKeywords(keywords)
    const before = jsonList(p.tags)
    if (JSON.stringify(next) === JSON.stringify(before)) return c.json({ keywords: next })
    const json = JSON.stringify(next)
    const stamp = now()
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE preprints SET tags = ?, modified_at = ?, updated_at = ? WHERE id = ?',
      ).bind(json, stamp, stamp, id),
      c.env.DB.prepare(
        'UPDATE preprint_versions SET tags = ? WHERE preprint_id = ? AND version = ?',
      ).bind(json, id, p.currentVersion),
      c.env.DB.prepare(
        `UPDATE submissions SET tags = ?, updated_at = ? WHERE preprint_id = ?
           AND state IN ('draft', 'pending', 'revisions_requested')`,
      ).bind(json, stamp, id),
      ...indexPreprint(c.env.DB, id),
    ])
    await logEvent(db(c), {
      entityType: 'preprint',
      entityId: id,
      actorId: user.id,
      kind: 'keywords_changed',
      data: { from: before, to: next },
    })
    await purge(c.env, catalogPathsFor(id))
    await markCatalogChanged(c.env.DB)
    return c.json({ keywords: next })
  })

  // --- Withdrawal requests (before /:id so the paths don't collide) -------------

  .post('/withdrawals', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const body = await readBody(c, WithdrawalBody)
    const [p] = await d
      .select()
      .from(schema.preprints)
      .where(eq(schema.preprints.id, body.preprintId))
    // The submitter, or an admin or editor of it on OSF.
    if (!p || !(await managesPreprint(c.env.DB, user.id, p.id))) {
      throw new HttpError(404, 'No such preprint of yours')
    }
    if (p.state !== 'published') throw new HttpError(409, 'This preprint is already withdrawn.')
    const [open] = await d
      .select()
      .from(schema.withdrawalRequests)
      .where(
        and(
          eq(schema.withdrawalRequests.preprintId, p.id),
          eq(schema.withdrawalRequests.state, 'pending'),
        ),
      )
    if (open) {
      throw new HttpError(
        409,
        'A withdrawal request for this preprint is already with the moderators.',
        {
          requestId: open.id,
        },
      )
    }
    const id = crypto.randomUUID()
    await d.insert(schema.withdrawalRequests).values({
      id,
      preprintId: p.id,
      requesterId: user.id,
      reason: body.reason,
    })
    await logEvent(d, {
      entityType: 'withdrawal',
      entityId: id,
      actorId: user.id,
      kind: 'requested',
      toState: 'pending',
      publicMessage: body.reason,
      data: { preprintId: p.id },
    })
    await logEvent(d, {
      entityType: 'preprint',
      entityId: p.id,
      actorId: user.id,
      kind: 'withdrawal_requested',
      data: { requestId: id },
    })
    const vars = {
      title: p.title,
      submitterName: user.name,
      recipientName: user.name,
      reason: body.reason,
    }
    // Every author hears of a request to withdraw their work, not only the one who asked.
    await notifyPreprintAuthors(
      d,
      c.env,
      p.id,
      await systemNotice(
        d,
        'sys-withdrawal-received',
        vars,
        {
          subject: `Withdrawal request received: ${p.title}`,
          body: `${user.name} has asked to withdraw "${p.title}" from PsyArXiv. Every author will be notified of the decision by email.`,
        },
        `/preprint/${p.id}`,
      ),
      { type: 'withdrawal', id },
      user.email,
    )
    return c.json({ id }, 201)
  })

  .get('/withdrawals/:id', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const [w] = await d
      .select()
      .from(schema.withdrawalRequests)
      .where(
        and(
          eq(schema.withdrawalRequests.id, c.req.param('id')),
          eq(schema.withdrawalRequests.requesterId, user.id),
        ),
      )
    if (!w) throw new HttpError(404, 'No such withdrawal request')
    const [p] = await d
      .select({
        id: schema.preprints.id,
        title: schema.preprints.title,
        state: schema.preprints.state,
      })
      .from(schema.preprints)
      .where(eq(schema.preprints.id, w.preprintId))
    const out: WithdrawalThread = {
      id: w.id,
      state: w.state,
      reason: w.reason,
      createdAt: w.createdAt,
      decidedAt: w.decidedAt,
      preprint: p ?? { id: w.preprintId, title: '(unknown preprint)', state: 'published' },
      thread: await timeline(d, 'withdrawal', w.id, user.id),
    }
    return c.json(out)
  })

  .post('/withdrawals/:id/reply', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const body = await readBody(c, ReplyBody)
    const [w] = await d
      .select()
      .from(schema.withdrawalRequests)
      .where(
        and(
          eq(schema.withdrawalRequests.id, c.req.param('id')),
          eq(schema.withdrawalRequests.requesterId, user.id),
        ),
      )
    if (!w) throw new HttpError(404, 'No such withdrawal request')
    await logEvent(d, {
      entityType: 'withdrawal',
      entityId: w.id,
      actorId: user.id,
      kind: 'author_reply',
      publicMessage: body.message,
    })
    await d
      .update(schema.withdrawalRequests)
      .set({ updatedAt: now() })
      .where(eq(schema.withdrawalRequests.id, w.id))
    return c.json({ ok: true })
  })

  // --- Drafts -------------------------------------------------------------------

  .post('/', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const body = await readBody(c, CreateBody)
    const id = crypto.randomUUID()

    if (body.version) {
      const [p] = await d
        .select()
        .from(schema.preprints)
        .where(eq(schema.preprints.id, body.version))
      if (!p) throw new HttpError(404, 'No such preprint')
      // The submitter, or an admin or editor of it on OSF.
      if (!(await managesPreprint(c.env.DB, user.id, p.id))) {
        throw new HttpError(
          403,
          p.source === 'osf' && !p.submitterId
            ? 'Connect the OSF account you used for this preprint (Profile, OSF account) to update it.'
            : 'Only the submitter of this preprint, its co-authors who can edit, or someone who could edit it on OSF, can update it.',
        )
      }
      if (p.state !== 'published')
        throw new HttpError(409, 'A withdrawn preprint cannot be versioned.')
      const open = await openSubmissionFor(d, p.id)
      if (open) {
        throw new HttpError(409, 'A new version of this preprint is already in progress.', {
          submissionId: open.id,
        })
      }

      // A copy of the version before it, as submitted (submissions/new-version.ts).
      const { from } = await startNewVersion(c.env.DB, p.id, user, id)
      // Every update starts from the current manuscript; the author replaces it if the paper
      // changed, or keeps it to change only the details.
      const carried = await carryCurrentFile(c.env, p.id, id, user.id)
      await logEvent(d, {
        entityType: 'submission',
        entityId: id,
        actorId: user.id,
        kind: 'version_started',
        toState: 'draft',
        data: {
          preprintId: p.id,
          fromVersion: p.currentVersion,
          fromSubmissionId: from,
          fileCarried: carried,
        },
      })
    } else {
      await checkDraftLimit(c.env, user)
      await d.insert(schema.submissions).values({ id, submitterId: user.id })
      // The submitter's names: the parts KF Auth stored for the account, else their ORCID
      // record's when ORCID answers in time, else the one name with no parts.
      const own = user.familyName
        ? { givenName: user.givenName, familyName: user.familyName }
        : user.orcid
          ? await orcidAuthor(c.env, user.orcid, 2500)
          : null
      await d.insert(schema.submissionAuthors).values({
        submissionId: id,
        position: 0,
        name: own?.familyName ? joinName(own.givenName, own.familyName) : user.name,
        givenName: own?.familyName ? (own.givenName ?? null) : null,
        familyName: own?.familyName ?? null,
        email: user.email,
        orcid: user.orcid,
        affiliation: user.affiliation,
        userId: user.id,
      })
      await logEvent(d, {
        entityType: 'submission',
        entityId: id,
        actorId: user.id,
        kind: 'created',
        toState: 'draft',
      })
    }
    c.status(201)
    return respond(c, d, id)
  })

  // Author lookups for the Authors step: an ORCID record's name and affiliation, and people
  // already in the catalog. Declared before `/:id` so the paths aren't read as ids.
  .get('/orcid', async (c) => {
    const people = await searchOrcid(c.env, (c.req.query('q') ?? '').slice(0, 300))
    if (!people) throw new HttpError(502, 'ORCID is not answering. Type the author in instead.')
    return c.json({ people })
  })

  .get('/orcid/:orcid', async (c) => {
    const orcid = normalizeOrcid(c.req.param('orcid'))
    if (!orcid) throw new HttpError(422, 'That ORCID iD is not valid.')
    return c.json(await orcidAuthor(c.env, orcid))
  })

  // The declarations asked before submitting, in their current wording.
  .get('/declarations', async (c) => {
    const set = await currentDeclarations(c.env.DB)
    if (!set) throw new HttpError(404, 'No declarations')
    return c.json(set)
  })

  // A scan of every name, so each search is kept a while, as ROR's are below.
  .get('/people', async (c) => {
    const q = (c.req.query('q') ?? '').trim().replace(/\s+/g, ' ').slice(0, 200)
    if (q.length < 3) return c.json({ people: [] })
    const people = await edgeCachedJson(
      c,
      POLICIES.record,
      `${c.env.APP_URL}/__people/search?q=${encodeURIComponent(q)}`,
      () => searchPeople(c.env.DB, q),
    )
    return c.json({ people: people ?? [] })
  })

  // ROR for affiliations: suggestions while typing, and a best match for pasted lists.
  .get('/ror', async (c) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 200)
    if (q.length < 2) return c.json({ organizations: [] })
    const orgs = await edgeCachedJson(
      c,
      POLICIES.reference,
      `${c.env.APP_URL}/__ror/search?q=${encodeURIComponent(q.toLowerCase())}`,
      () => searchRor(q),
    )
    return c.json({ organizations: orgs ?? [] })
  })

  .get('/ror/match', async (c) => {
    const a = (c.req.query('affiliation') ?? '').trim().slice(0, 300)
    if (a.length < 3) return c.json({ organization: null })
    const org = await edgeCachedJson(
      c,
      POLICIES.reference,
      `${c.env.APP_URL}/__ror/match?a=${encodeURIComponent(a.toLowerCase())}`,
      () => matchRor(a),
    )
    return c.json({ organization: org })
  })

  .get('/:id', async (c) => respond(c, db(c), c.req.param('id')))

  // --- Appeals and submitting again (submissions/appeal.ts) -------------------
  // OSF history the account claimed included, which has no page of its own here.

  .get('/:id/appeal', async (c) => {
    const row = await loadMine(c.env.DB, c.req.param('id'), c.get('user').id)
    const rule = ruleFor(row)
    return c.json({
      rule,
      appeal: row.appeal_state
        ? await appealFor(c.env.DB, row.id, row.appeal_state, row.appeal_at)
        : null,
      canSubmitAgain: row.state === 'rejected',
    })
  })

  .post('/:id/appeal', async (c) => {
    const user = c.get('user')
    const body = await readBody(
      c,
      z.object({
        reason: z
          .string()
          .trim()
          .min(20, 'Say in a few sentences why the decision should be reconsidered')
          .max(5000),
      }),
    )
    const row = await loadMine(c.env.DB, c.req.param('id'), user.id)
    if (!(await requestAppeal(c.env.DB, row))) {
      throw new HttpError(409, 'This submission changed; reload the page.')
    }
    // Nothing is sent to the moderators: it waits under Staff, Submissions, Appeal requests.
    await logEvent(db(c), {
      entityType: 'submission',
      entityId: row.id,
      actorId: user.id,
      kind: 'appeal_requested',
      data: { reason: body.reason },
    })
    return c.json({ appealState: 'requested' }, 201)
  })

  .post('/:id/submit-again', async (c) => {
    const user = c.get('user')
    const row = await loadMine(c.env.DB, c.req.param('id'), user.id)
    if (row.state !== 'rejected') {
      throw new HttpError(409, 'Only a rejected submission can be submitted again.')
    }
    const id = await copyForResubmission(c.env, row.id, user.id)
    await logEvent(db(c), {
      entityType: 'submission',
      entityId: id,
      actorId: user.id,
      kind: 'created',
      toState: 'draft',
      data: { from: row.id },
    })
    return c.json({ id }, 201)
  })

  .get('/:id/timeline', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const { row } = await visible(c, d, c.req.param('id'))
    return c.json({ timeline: await timeline(d, 'submission', row.id, user.id) })
  })

  .patch('/:id', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const row = await loadOwned(d, c.req.param('id'), user.id)
    requireEditable(row)
    const body = await readBody(c, PatchBody)

    const patch: Partial<typeof schema.submissions.$inferInsert> = { updatedAt: now() }
    if (body.title !== undefined) patch.title = body.title.replace(/\s+/g, ' ').trim()
    if (body.abstract !== undefined) patch.abstract = body.abstract.trim()
    if (body.licenseId !== undefined) {
      if (body.licenseId) {
        const [l] = await d
          .select()
          .from(schema.licenses)
          .where(eq(schema.licenses.id, body.licenseId))
        if (!l || !l.selectable) throw new HttpError(422, 'Choose CC BY 4.0 or CC0 1.0.')
        if (row.preprintId) {
          const [p] = await d
            .select({ licenseId: schema.preprints.licenseId })
            .from(schema.preprints)
            .where(eq(schema.preprints.id, row.preprintId))
          if (!licenseAllowedAfter(p?.licenseId, body.licenseId)) {
            throw new HttpError(
              422,
              'Earlier versions are CC0, so new versions stay CC0: a license can only become more permissive.',
            )
          }
        }
      }
      patch.licenseId = body.licenseId
    }
    if (body.hasCoi !== undefined) patch.hasCoi = body.hasCoi
    if (body.coiStatement !== undefined) patch.coiStatement = body.coiStatement?.trim() || null
    if (body.dataStatus !== undefined) patch.dataStatus = body.dataStatus
    if (body.dataLinks !== undefined) patch.dataLinks = body.dataLinks
    if (body.preregStatus !== undefined) patch.preregStatus = body.preregStatus
    if (body.preregLinks !== undefined) patch.preregLinks = body.preregLinks
    if (body.materialsStatus !== undefined) patch.materialsStatus = body.materialsStatus
    if (body.materialsLinks !== undefined) patch.materialsLinks = body.materialsLinks
    if (body.supplementLinks !== undefined) patch.supplementLinks = body.supplementLinks
    if (body.tags !== undefined) patch.tags = [...new Set(body.tags)]
    if (body.language !== undefined) {
      if (!LANGUAGE_CODES.includes(body.language)) throw new HttpError(422, 'Unknown language')
      patch.language = body.language
    }
    if (body.publicationDoi !== undefined) patch.publicationDoi = normalizeDoi(body.publicationDoi)
    if (body.changeNote !== undefined) patch.changeNote = body.changeNote?.trim() || null

    const saved = await d
      .update(schema.submissions)
      .set(patch)
      .where(editable(row.id))
      .returning({ id: schema.submissions.id })
    if (!saved.length) throw new HttpError(409, NOT_EDITABLE)
    return respond(c, d, row.id)
  })

  .put('/:id/authors', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const row = await loadOwned(d, c.req.param('id'), user.id)
    requireEditable(row)
    const body = await readBody(c, AuthorsBody)
    // One corresponding author: the first marked, else the first author.
    const corresponding = correspondingIndex(body.authors)

    // The rows as saved before: their account links (made when that author signed in with the
    // address, submissions/coauthors.ts) and catalog people carry over.
    const previous = await d
      .select()
      .from(schema.submissionAuthors)
      .where(eq(schema.submissionAuthors.submissionId, row.id))
    // Entries tied to an account keep it and the account's address (submissions/author-links.ts).
    const accountEmails = await accountEmailsOf(
      c.env.DB,
      previous.map((p) => p.userId).filter((u): u is string => !!u),
    )
    const links = authorLinks(body.authors, previous, user, accountEmails)
    const rows = body.authors.map((a, i) => {
      const familyName = a.familyName || null
      const givenName = familyName ? a.givenName || null : null
      const name = familyName ? joinName(givenName, familyName) : a.name || ''
      if (!name) throw new HttpError(422, 'Each author needs a family name.')
      const { userId, email } = links[i]!
      return {
        submissionId: row.id,
        position: i,
        name,
        givenName,
        familyName,
        email,
        affiliation: a.affiliation?.trim() || null,
        // A ROR id only goes with an affiliation it names.
        affiliationRor: a.affiliation?.trim() ? a.affiliationRor || null : null,
        corresponding: i === corresponding,
        access: a.access ?? 'view',
        userId,
      }
    })
    // ORCID iDs come only from authors' own accounts, verified by signing in to ORCID:
    // a submitter can't vouch for someone else's iD. A typed one is ignored.
    const orcids = await accountOrcids(
      c.env.DB,
      rows.map((r) => r.userId).filter((u): u is string => !!u),
    )
    const personFor = (name: string, orcid: string | null) =>
      previous.find((p) => p.personId && ((orcid && p.orcid === orcid) || p.name === name))
        ?.personId ?? null

    // One batch, so the list is replaced in a single transaction: a long list saved row by row
    // could fail partway and leave the submission with only some of its authors.
    await editBatch(d, row.id, [
      d.delete(schema.submissionAuthors).where(eq(schema.submissionAuthors.submissionId, row.id)),
      ...rows.map((r) => {
        const orcid = (r.userId && orcids.get(r.userId)) || null
        return d
          .insert(schema.submissionAuthors)
          .values({ ...r, orcid, personId: personFor(r.name, orcid) })
      }),
    ])
    return respond(c, d, row.id)
  })

  .put('/:id/subjects', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const row = await loadOwned(d, c.req.param('id'), user.id)
    requireEditable(row)
    const { subjectIds } = await readBody(c, SubjectsBody)
    const ids = [...new Set(subjectIds)]
    const current = (
      await d
        .select({ id: schema.submissionSubjects.subjectId })
        .from(schema.submissionSubjects)
        .where(eq(schema.submissionSubjects.submissionId, row.id))
    ).map((r) => r.id)
    const found = ids.length
      ? await d
          .select({ id: schema.subjects.id, active: schema.subjects.active })
          .from(schema.subjects)
          .where(inArray(schema.subjects.id, ids))
      : []
    const offered = new Set(found.filter((s) => s.active).map((s) => s.id))
    const problem = subjectSaveProblem(current, ids, offered)
    if (problem) throw new HttpError(422, problem)
    // One batch, so the list is replaced in a single transaction: two quick saves used to
    // interleave their deletes and inserts and fail on a duplicate row.
    await editBatch(d, row.id, [
      d.delete(schema.submissionSubjects).where(eq(schema.submissionSubjects.submissionId, row.id)),
      ...ids.map((subjectId) =>
        d
          .insert(schema.submissionSubjects)
          .values({ submissionId: row.id, subjectId })
          .onConflictDoNothing(),
      ),
    ])
    return respond(c, d, row.id)
  })

  .post('/:id/file', async (c) => {
    const d = db(c)
    const user = c.get('user')
    const row = await loadOwned(d, c.req.param('id'), user.id)
    requireEditable(row)

    const form = await c.req.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string')
      throw new HttpError(422, 'Attach the manuscript as `file`.')
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new HttpError(413, `The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`)
    }
    if (file.size === 0) throw new HttpError(422, 'That file is empty.')
    // PDF, .docx, Markdown or plain text; never .doc or .odt (src/shared/documents.ts).
    const mime = uploadType(file.type, file.name)
    if (!mime) throw new HttpError(415, UPLOAD_REFUSED)

    const bytes = await file.arrayBuffer()
    if (!matchesType(mime, new Uint8Array(bytes))) throw new HttpError(415, UPLOAD_MISMATCH)
    const upload = await startUpload(c.env, user, row.id)
    const { hash, size } = await putFile(c.env, bytes, mime, user.id)
    const name =
      file.name.replace(/[/\\]/g, '_').slice(0, 200) || `manuscript.${UPLOAD_TYPES[mime]}`
    const replaced = !!row.fileHash
    const saved = await d
      .update(schema.submissions)
      .set({ fileHash: hash, fileName: name, fileSize: size, fileMime: mime, updatedAt: now() })
      .where(editable(row.id))
      .returning({ id: schema.submissions.id })
    if (!saved.length) throw new HttpError(409, NOT_EDITABLE)
    await finishUpload(c.env, upload, { name, size, hash, replaced })
    return respond(c, d, row.id)
  })

  .post('/:id/submit', (c) => transition(c, 'submit', 'submitted'))
  .post('/:id/resubmit', (c) => transition(c, 'resubmit', 'resubmitted'))
  .post('/:id/cancel', (c) => transition(c, 'cancel', 'canceled'))
  .post('/:id/retract', (c) => transition(c, 'retract', 'retracted'))

/** The people panel of a posted preprint for this user; 404 unless they may manage it. */
async function peopleList(
  d1: D1Database,
  userId: string,
  preprintId: string,
): Promise<PreprintPeopleList> {
  const role = await preprintRole(d1, userId, preprintId)
  if (!role || !MANAGES.includes(role)) throw new HttpError(404, 'No such preprint of yours')
  const { source, people } = await preprintPeople(d1, preprintId, userId)
  return {
    source,
    canChange: source === 'native' || role === 'submitter' || role === 'admin',
    people,
  }
}
