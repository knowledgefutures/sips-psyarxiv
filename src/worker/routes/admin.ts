/**
 * Admin: people and roles, the moderators' message templates, the subject taxonomy (crum S7), the
 * email log, the bulk dumps, and the moderation numbers (M15).
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'

import * as schema from '~/db/schema'
import { FEEDBACK_LABEL_COLORS } from '~/shared/feedback'
import { atLeast } from '~/shared/roles'

import { listBetaUpdates } from '../beta-updates'
import { purge } from '../cache'
import { markCatalogChanged } from '../catalog/aggregates'
import { buildDump, dumpYears, listDumps } from '../catalog/dumps'
import { listChecks } from '../checks'
import { db } from '../db'
import type { AppContext, AppEnv } from '../env'
import { HttpError, intParam, now, readBody } from '../http'
import {
  type InvitationResult,
  type InvitationTemplate,
  revokeInvitation,
  sendInvitation,
} from '../invitations'
import { requireRole } from '../middleware'
import { readMirrorState, writeMirrorState } from '../mirror'
import { claimOsfRecords } from '../osf-claim'

const LabelBody = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.enum(FEEDBACK_LABEL_COLORS).optional(),
})

/** Label names are unique ignoring case, so "tabled" can't sit beside "Tabled". */
async function assertLabelNameFree(db: D1Database, name: string, exceptId = '') {
  const clash = await db
    .prepare('SELECT id FROM feedback_labels WHERE lower(name) = lower(?) AND id != ?')
    .bind(name, exceptId)
    .first()
  if (clash) throw new HttpError(409, `There is already a label called “${name}”.`)
}

const BetaUpdateBody = z
  .object({
    /** UTC timestamp; readers see it as a day in their own time zone. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/),
    kind: z.enum(schema.BETA_UPDATE_KINDS),
    title: z.string().trim().min(1).max(300),
    body: z.string().max(5000).nullable().optional(),
    place: z.string().max(200).nullable().optional(),
    /** A path on this site, so the link can't point elsewhere. */
    path: z
      .string()
      .trim()
      .max(500)
      .regex(/^\/(?![/\\])/, 'A link here is a path on this site, starting with /')
      .nullable()
      .optional()
      .or(z.literal('')),
    feedbackIds: z.array(z.string().uuid()).max(100),
  })
  // An answer's title is the question, so it needs the answer itself.
  .refine((b) => b.kind !== 'answer' || !!b.body?.trim(), {
    message: 'An answer needs the answer as well as the question.',
    path: ['body'],
  })

/** Notes an update answers count as resolved. */
function resolveNotes(db: D1Database, ids: string[]) {
  return db
    .prepare(
      `UPDATE feedback SET status = 'resolved', updated_at = datetime('now')
       WHERE id IN (SELECT value FROM json_each(?)) AND status != 'resolved'`,
    )
    .bind(JSON.stringify(ids))
}

const Languages = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z]{2,3}$/),
  )
  .max(20)

const NewUser = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  name: z.string().trim().optional(),
  role: z.enum(schema.ROLES),
  betaTester: z.boolean().optional(),
  /** Email them an invitation (moderator welcome, beta tester invitation). Off unless asked. */
  sendInvitation: z.boolean().optional(),
})

const PatchUser = z.object({
  role: z.enum(schema.ROLES).optional(),
  status: z.enum(schema.USER_STATUSES).optional(),
  languages: Languages.optional(),
  name: z.string().trim().min(1).optional(),
  betaTester: z.boolean().optional(),
  /** With `betaTester: true`: email the beta tester invitation. Off unless asked. */
  sendInvitation: z.boolean().optional(),
})

const Template = z.object({
  kind: z.enum(schema.TEMPLATE_KINDS),
  title: z.string().trim().min(1),
  subject: z.string().trim().nullable().optional(),
  publicReason: z.string().trim().nullable().optional(),
  body: z.string().trim().min(1),
  active: z.boolean().optional(),
})

const CheckIn = z.object({
  label: z.string().trim().min(1, 'A check needs a label').max(200),
  message: z.string().trim().max(2000).optional(),
  active: z.boolean().optional(),
})

/** A stable key from a new check's label: `contact-email`, `contact-email-2`. */
async function checkKey(d1: D1Database, label: string): Promise<string> {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'check'
  const { results } = await d1
    .prepare("SELECT key FROM moderation_checks WHERE key = ? OR key LIKE ? || '-%'")
    .bind(base, base)
    .all<{ key: string }>()
  const taken = new Set(results.map((r) => r.key))
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`
  return key
}

const SubjectIn = z.object({
  name: z.string().trim().min(1).max(120),
  parentId: z.string().nullable().optional(),
})

const MemberIn = z.object({
  name: z.string().trim().min(1).max(200),
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\//, 'A link starts with https://')
    .nullable()
    .optional()
    .or(z.literal('')),
})

const SubjectPatch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  active: z.boolean().optional(),
})

/** Invitations sent in one bulk add; KF Auth also limits a client to 300 a day. */
const MAX_BULK_INVITATIONS = 100

/** An invitation for a user row, sent by KF Auth (../invitations.ts). */
const invite = (
  c: AppContext,
  template: InvitationTemplate,
  u: { id: string; email: string; name: string },
) => sendInvitation(c, db(c), { template, userId: u.id, email: u.email, name: u.name })

/** How the invitations in one request went, for the admin who asked. */
function inviteOutcome(results: InvitationResult[]): { invited: boolean; inviteError?: string } {
  const failed = results.find((r) => !r.sent)
  return {
    invited: results.some((r) => r.sent),
    ...(failed?.error ? { inviteError: failed.error } : {}),
  }
}

/** Rewrite the FTS `subject` column for preprints tagged with any of these subjects. */
async function refreshSubjectIndex(c: AppContext, subjectIds: string[]) {
  const ids = JSON.stringify(subjectIds)
  const { results } = await c.env.DB.prepare(
    `SELECT p.seq, p.id FROM preprints p WHERE p.id IN (
       SELECT preprint_id FROM preprint_subjects WHERE subject_id IN (SELECT value FROM json_each(?)))`,
  )
    .bind(ids)
    .all<{ seq: number; id: string }>()
  // Batches of 200 statements: one D1 round trip each, each statement two parameters.
  for (let i = 0; i < results.length; i += 200) {
    const slice = results.slice(i, i + 200)
    await c.env.DB.batch(
      slice.map((r) =>
        c.env.DB.prepare(
          `UPDATE preprints_fts SET subject = (
             SELECT group_concat(s.name, '; ') FROM preprint_subjects ps
             JOIN subjects s ON s.id = ps.subject_id WHERE ps.preprint_id = ?)
           WHERE rowid = ?`,
        ).bind(r.id, r.seq),
      ),
    )
  }
  return results.length
}

export const adminRoutes = new Hono<AppEnv>()
  .use('*', requireRole('admin'))
  // A taxonomy edit changes the public subject tree: drop this colo's cached copy so the admin
  // sees it at once (other colos refresh within the reference policy's window), and have the
  // cron recount the stored subject counts and facets.
  .use('/subjects/*', async (c, next) => {
    await next()
    if (c.req.method !== 'GET') {
      await markCatalogChanged(c.env.DB)
      await purge(c.env, ['/api/v1/subjects'])
    }
  })
  .use('/subjects', async (c, next) => {
    await next()
    if (c.req.method !== 'GET') await purge(c.env, ['/api/v1/subjects'])
  })
  .use('/members/*', async (c, next) => {
    await next()
    if (c.req.method !== 'GET') await purge(c.env, ['/api/v1/members'])
  })
  .use('/members', async (c, next) => {
    await next()
    if (c.req.method !== 'GET') await purge(c.env, ['/api/v1/members'])
  })

  // --- People ----------------------------------------------------------------

  .get('/users', async (c) => {
    const q = c.req.query('q')?.trim()
    const role = c.req.query('role')
    const where: string[] = []
    const binds: unknown[] = []
    if (q) {
      where.push('(u.email LIKE ? OR u.name LIKE ?)')
      binds.push(`%${q}%`, `%${q}%`)
    }
    if (role === 'beta') where.push('u.beta_tester = 1')
    else if (role && schema.ROLES.includes(role as schema.Role)) {
      where.push('u.role = ?')
      binds.push(role)
    }
    const { results } = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.name, u.role, u.status, u.orcid, u.languages,
         u.last_seen_at AS lastSeenAt, u.created_at AS createdAt, u.beta_tester AS betaTester,
         (SELECT count(*) FROM submissions s WHERE s.submitter_id = u.id AND s.state != 'draft') AS submissions,
         (SELECT count(*) FROM events e WHERE e.actor_id = u.id
            AND e.kind IN ('accept','request_revisions','reject','decline')) AS decisions
       FROM users u ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, u.name
       LIMIT 500`,
    )
      .bind(...binds)
      .all<Record<string, unknown>>()
    return c.json({
      users: results.map((u) => ({
        ...u,
        languages: JSON.parse((u['languages'] as string) ?? '[]'),
        betaTester: !!u['betaTester'],
        // Added by an admin and not yet signed in: the id is ours, not KF's.
        invited: !u['lastSeenAt'],
      })),
    })
  })

  .post('/users', async (c) => {
    const body = await readBody(c, NewUser)
    const d = db(c)
    const [existing] = await d.select().from(schema.users).where(eq(schema.users.email, body.email))
    if (existing) {
      await d
        .update(schema.users)
        .set({
          role: body.role,
          ...(body.betaTester !== undefined ? { betaTester: body.betaTester } : {}),
          updatedAt: now(),
        })
        .where(eq(schema.users.id, existing.id))
      // Invitations go only when the admin asked for them (an email per toggle would make a
      // demo of this page send real mail). KF Auth sends them; see ../invitations.ts.
      const results: InvitationResult[] = []
      if (body.sendInvitation) {
        if (atLeast(body.role, 'moderator') && !atLeast(existing.role, 'moderator'))
          results.push(await invite(c, 'sys-moderator-added', existing))
        if (body.betaTester && !existing.betaTester)
          results.push(await invite(c, 'sys-beta-tester-added', existing))
      }
      return c.json({ id: existing.id, updated: true, ...inviteOutcome(results) })
    }
    const [row] = await d
      .insert(schema.users)
      .values({
        email: body.email,
        name: body.name || body.email.split('@')[0]!,
        role: body.role,
        betaTester: body.betaTester ?? false,
      })
      .returning()
    // One invitation is enough: a moderator who is also a beta tester gets the moderator one.
    const results: InvitationResult[] = []
    if (body.sendInvitation) {
      if (atLeast(body.role, 'moderator'))
        results.push(await invite(c, 'sys-moderator-added', row!))
      else if (body.betaTester) results.push(await invite(c, 'sys-beta-tester-added', row!))
    }
    return c.json({ id: row!.id, created: true, ...inviteOutcome(results) }, 201)
  })

  .patch('/users/:id', async (c) => {
    const body = await readBody(c, PatchUser)
    const id = c.req.param('id')
    const me = c.get('user')
    if (id === me.id && ((body.role && body.role !== 'admin') || body.status === 'blocked')) {
      throw new HttpError(422, 'You cannot remove your own admin role. Ask another admin.')
    }
    const d = db(c)
    const set: Partial<typeof schema.users.$inferInsert> = { updatedAt: now() }
    if (body.role) set.role = body.role
    if (body.status) set.status = body.status
    if (body.languages) set.languages = body.languages
    if (body.name) set.name = body.name
    if (body.betaTester !== undefined) set.betaTester = body.betaTester
    const [before] = await d.select().from(schema.users).where(eq(schema.users.id, id))
    if (!before) throw new HttpError(404, 'No such user')
    const res = await d.update(schema.users).set(set).where(eq(schema.users.id, id)).returning()
    // The invitation goes only when the admin chose to send it as they ticked the box; unticking
    // withdraws a link still pending.
    const results: InvitationResult[] = []
    if (body.betaTester === true && !before.betaTester && body.sendInvitation)
      results.push(await invite(c, 'sys-beta-tester-added', before))
    if (body.betaTester === false && before.betaTester)
      await revokeInvitation(c, d, before.id, 'sys-beta-tester-added')
    return c.json({ ...res[0], ...inviteOutcome(results) })
  })

  // --- Manuscript copies (mirror.ts) -------------------------------------------

  /** Pause or resume the copy job; it stays where it is in the queue either way. */
  .post('/osf/copies/pause', async (c) => {
    const { paused } = await readBody(c, z.object({ paused: z.boolean() }))
    const state = await readMirrorState(c.env.DB)
    state.manualPause = paused
    if (!paused) delete state.pausedUntil
    await writeMirrorState(c.env.DB, state)
    return c.json({ paused })
  })

  /** Put failed (or gone) files back in the queue with a fresh count of attempts. */
  .post('/osf/copies/retry', async (c) => {
    const { status } = await readBody(c, z.object({ status: z.enum(['failed', 'gone']) }))
    const r = await c.env.DB.prepare(
      `UPDATE osf_files SET status = 'pending', attempts = 0, updated_at = datetime('now')
       WHERE status = ?`,
    )
      .bind(status)
      .run()
    return c.json({ requeued: r.meta.changes })
  })

  // --- OSF claims (osf-claim.ts) ---------------------------------------------

  /**
   * Sign-in claims that stopped: an OSF person (or GUID) that matched someone but already
   * belongs to another account. Newest first.
   */
  .get('/osf/claims', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT e.id, e.kind, e.created_at AS at, e.entity_id AS userId,
         u.name AS userName, u.email AS userEmail,
         json_extract(e.data, '$.personId') AS personId,
         json_extract(e.data, '$.guid') AS guid,
         json_extract(e.data, '$.linkedTo') AS linkedTo,
         o.name AS linkedToName, o.email AS linkedToEmail
       FROM events e
       LEFT JOIN users u ON u.id = e.entity_id
       LEFT JOIN users o ON o.id = json_extract(e.data, '$.linkedTo')
       WHERE e.entity_type = 'user' AND e.kind IN ('osf.claim_conflict', 'osf.guid_conflict')
       ORDER BY e.created_at DESC LIMIT 200`,
    ).all()
    return c.json({ conflicts: results })
  })

  /**
   * Claim by hand: an OSF person, and the preprints they submitted, to an account. For a merged
   * OSF account (its GUID never signs in again) or someone who lost access to theirs. Refuses a
   * person who already belongs to another account; that is a conversation, not a click.
   */
  .post('/osf/claims', async (c) => {
    const body = await readBody(
      c,
      z.object({
        personId: z
          .string()
          .trim()
          .regex(/^osf:[a-z0-9]{5,10}$/i, 'An OSF person id, osf:<guid>'),
        email: z.email().transform((e) => e.trim().toLowerCase()),
      }),
    )
    const target = await c.env.DB.prepare(`SELECT id FROM users WHERE lower(email) = ?`)
      .bind(body.email)
      .first<{ id: string }>()
    if (!target) throw new HttpError(404, 'No account with that email has signed in here.')
    const person = await c.env.DB.prepare(`SELECT user_id FROM people WHERE id = ?`)
      .bind(body.personId)
      .first<{ user_id: string | null }>()
    if (!person) throw new HttpError(404, 'No OSF person with that id.')
    if (person.user_id && person.user_id !== target.id) {
      throw new HttpError(409, 'That OSF person already belongs to another account.')
    }
    const result = await claimOsfRecords(
      c.env.DB,
      target.id,
      {},
      { personIds: [body.personId], actorId: c.get('user').id },
    )
    return c.json(result)
  })

  // --- Beta testers and their feedback ---------------------------------------

  .get('/testers', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.name, u.last_seen_at AS lastSeenAt,
         (SELECT count(*) FROM feedback f WHERE f.user_id = u.id) AS feedbackCount
       FROM users u WHERE u.beta_tester = 1 ORDER BY u.email`,
    ).all()
    return c.json({ testers: results })
  })

  /** Add testers by email, one or many. A new address gets an account row, adopted on sign-in. */
  .post('/testers', async (c) => {
    const { emails, sendInvitations } = await readBody(
      c,
      z.object({
        emails: z.array(z.string().trim().toLowerCase().email()).min(1).max(500),
        // Invitations in one request are capped (see below); KF also limits a client per day.
        /** Email each new tester an invitation. Off unless asked. */
        sendInvitations: z.boolean().optional(),
      }),
    )
    const unique = [...new Set(emails)]
    // Only people who were not testers already get an invitation.
    const { results: already } = await c.env.DB.prepare(
      `SELECT email FROM users WHERE beta_tester = 1 AND email IN (SELECT value FROM json_each(?))`,
    )
      .bind(JSON.stringify(unique))
      .all<{ email: string }>()
    const had = new Set(already.map((r) => r.email))
    await c.env.DB.batch(
      unique.flatMap((email) => [
        c.env.DB.prepare(
          `INSERT OR IGNORE INTO users (id, email, name, role) VALUES (?, ?, ?, 'author')`,
        ).bind(crypto.randomUUID(), email, email.split('@')[0]!),
        c.env.DB.prepare(
          `UPDATE users SET beta_tester = 1, updated_at = datetime('now') WHERE email = ?`,
        ).bind(email),
      ]),
    )
    const fresh = sendInvitations ? unique.filter((e) => !had.has(e)) : []
    if (sendInvitations && fresh.length > MAX_BULK_INVITATIONS) {
      throw new HttpError(
        422,
        `Invitations are sent at most ${MAX_BULK_INVITATIONS} at a time. Add the rest in another batch.`,
      )
    }
    const failed: { email: string; error: string }[] = []
    let invited = 0
    if (fresh.length) {
      const { results: rows } = await c.env.DB.prepare(
        `SELECT id, email, name FROM users WHERE email IN (SELECT value FROM json_each(?))`,
      )
        .bind(JSON.stringify(fresh))
        .all<{ id: string; email: string; name: string }>()
      for (const r of rows) {
        const result = await invite(c, 'sys-beta-tester-added', r)
        if (result.sent) invited++
        else failed.push({ email: r.email, error: result.error ?? 'not sent' })
        // KF's limits answer every later request the same way; stop rather than repeat it.
        if (
          !result.sent &&
          /too many|not enabled|credentials|does not offer/.test(result.error ?? '')
        )
          break
      }
    }
    return c.json({ added: unique.length, invited, failed })
  })

  .delete('/testers/:id', async (c) => {
    await c.env.DB.prepare(
      `UPDATE users SET beta_tester = 0, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(c.req.param('id'))
      .run()
    return c.json({ ok: true })
  })

  .get('/feedback', async (c) => {
    const status = c.req.query('status')
    const ok = status && (schema.FEEDBACK_STATUSES as readonly string[]).includes(status)
    const { results } = await c.env.DB.prepare(
      `SELECT f.id, f.number, f.path, f.selector, f.element_text AS elementText, f.note, f.viewport,
         f.look, f.screenshot_key IS NOT NULL AS hasScreenshot,
         f.status, f.created_at AS createdAt, u.name AS userName, u.email AS userEmail
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
       ${ok ? 'WHERE f.status = ?' : ''} ORDER BY f.created_at DESC LIMIT 500`,
    )
      .bind(...(ok ? [status] : []))
      .all<Record<string, unknown>>()
    const ids = JSON.stringify(results.map((r) => r['id']))
    const [counts, comments, links] = await c.env.DB.batch<Record<string, unknown>>([
      c.env.DB.prepare('SELECT status, count(*) AS n FROM feedback GROUP BY status'),
      c.env.DB.prepare(
        `SELECT fc.id, fc.feedback_id AS feedbackId, fc.body, fc.created_at AS createdAt,
           fc.updated_at AS updatedAt, fc.user_id AS userId, fc.author_image AS userImage, u.name AS userName
         FROM feedback_comments fc LEFT JOIN users u ON u.id = fc.user_id
         WHERE fc.feedback_id IN (SELECT value FROM json_each(?))
         ORDER BY fc.created_at`,
      ).bind(ids),
      c.env.DB.prepare(
        `SELECT feedback_id AS feedbackId, label_id AS labelId FROM feedback_label_links
         WHERE feedback_id IN (SELECT value FROM json_each(?))`,
      ).bind(ids),
    ])
    const byNote = new Map<unknown, Record<string, unknown>[]>()
    for (const cm of comments!.results) {
      byNote.set(cm['feedbackId'], [...(byNote.get(cm['feedbackId']) ?? []), cm])
    }
    const labelsOf = new Map<unknown, string[]>()
    for (const l of links!.results) {
      labelsOf.set(l['feedbackId'], [
        ...(labelsOf.get(l['feedbackId']) ?? []),
        String(l['labelId']),
      ])
    }
    return c.json({
      feedback: results.map((r) => ({
        ...r,
        hasScreenshot: !!r['hasScreenshot'],
        comments: byNote.get(r['id']) ?? [],
        labelIds: labelsOf.get(r['id']) ?? [],
      })),
      counts: Object.fromEntries(
        (counts!.results as { status: string; n: number }[]).map((r) => [r.status, r.n]),
      ),
    })
  })

  /**
   * Every note by number, whatever its status, so an update can link notes typed as numbers and
   * show them as #46 links. Small: one line of each note.
   */
  .get('/feedback-index', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT f.id, f.number, f.status, substr(f.note, 1, 140) AS excerpt, u.name AS userName
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.number IS NOT NULL ORDER BY f.number`,
    ).all()
    return c.json({ notes: results })
  })

  // --- Feedback labels: admins' bins beside the status ("Tabled", "Aspirational") ---

  /** Every label in order, with how many notes carry it. */
  .get('/feedback-labels', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT l.id, l.name, l.color, l.position,
         (SELECT count(*) FROM feedback_label_links k WHERE k.label_id = l.id) AS count
       FROM feedback_labels l ORDER BY l.position, l.name`,
    ).all()
    return c.json({ labels: results })
  })

  .post('/feedback-labels', async (c) => {
    const body = await readBody(c, LabelBody)
    await assertLabelNameFree(c.env.DB, body.name)
    const id = crypto.randomUUID()
    await c.env.DB.prepare(
      `INSERT INTO feedback_labels (id, name, color, position)
       VALUES (?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM feedback_labels))`,
    )
      .bind(id, body.name, body.color ?? 'gray')
      .run()
    return c.json({ id }, 201)
  })

  /** The labels in a new order: every label id, first to last. */
  .put('/feedback-labels/order', async (c) => {
    const { ids } = await readBody(c, z.object({ ids: z.array(z.string().uuid()).max(200) }))
    const list = JSON.stringify(ids)
    await c.env.DB.prepare(
      `UPDATE feedback_labels
       SET position = (SELECT j.key FROM json_each(?) j WHERE j.value = feedback_labels.id),
         updated_at = datetime('now')
       WHERE id IN (SELECT value FROM json_each(?))`,
    )
      .bind(list, list)
      .run()
    return c.json({ ok: true })
  })

  /** Rename or recolour. Notes link by id, so a rename reaches every note. */
  .patch('/feedback-labels/:id', async (c) => {
    const body = await readBody(c, LabelBody.partial())
    if (body.name) await assertLabelNameFree(c.env.DB, body.name, c.req.param('id'))
    const { meta } = await c.env.DB.prepare(
      `UPDATE feedback_labels SET name = coalesce(?, name), color = coalesce(?, color),
         updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(body.name ?? null, body.color ?? null, c.req.param('id'))
      .run()
    if (!meta.changes) throw new HttpError(404, 'No such label')
    return c.json({ ok: true })
  })

  /** Remove a label, and take it off every note that has it. */
  .delete('/feedback-labels/:id', async (c) => {
    const id = c.req.param('id')
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM feedback_label_links WHERE label_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM feedback_labels WHERE id = ?').bind(id),
    ])
    return c.json({ ok: true })
  })

  /** Add a label to, or take it off, one or several notes. */
  .post('/feedback/labels', async (c) => {
    const body = await readBody(
      c,
      z.object({
        feedbackIds: z.array(z.string().uuid()).min(1).max(500),
        labelId: z.string().uuid(),
        add: z.boolean(),
      }),
    )
    const ids = JSON.stringify(body.feedbackIds)
    await (
      body.add
        ? c.env.DB.prepare(
            `INSERT OR IGNORE INTO feedback_label_links (feedback_id, label_id)
           SELECT f.id, l.id FROM feedback f, feedback_labels l
           WHERE f.id IN (SELECT value FROM json_each(?)) AND l.id = ?`,
          ).bind(ids, body.labelId)
        : c.env.DB.prepare(
            `DELETE FROM feedback_label_links
           WHERE feedback_id IN (SELECT value FROM json_each(?)) AND label_id = ?`,
          ).bind(ids, body.labelId)
    ).run()
    return c.json({ ok: true })
  })

  /** An admin's planning comment on a note. Testers never see these. */
  .post('/feedback/:id/comments', async (c) => {
    const { body } = await readBody(c, z.object({ body: z.string().trim().min(1).max(5000) }))
    const note = await c.env.DB.prepare('SELECT id FROM feedback WHERE id = ?')
      .bind(c.req.param('id'))
      .first()
    if (!note) throw new HttpError(404, 'No such feedback')
    const id = crypto.randomUUID()
    await c.env.DB.prepare(
      `INSERT INTO feedback_comments (id, feedback_id, user_id, author_image, body)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, c.req.param('id'), c.get('user').id, c.get('session')?.image ?? null, body)
      .run()
    return c.json({ id }, 201)
  })

  /** Only its author edits a comment. */
  .patch('/feedback/comments/:id', async (c) => {
    const { body } = await readBody(c, z.object({ body: z.string().trim().min(1).max(5000) }))
    const { meta } = await c.env.DB.prepare(
      `UPDATE feedback_comments SET body = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
    )
      .bind(body, c.req.param('id'), c.get('user').id)
      .run()
    if (!meta.changes) throw new HttpError(404, 'No such comment of yours')
    return c.json({ ok: true })
  })

  /** Only its author removes a comment. */
  .delete('/feedback/comments/:id', async (c) => {
    const { meta } = await c.env.DB.prepare(
      'DELETE FROM feedback_comments WHERE id = ? AND user_id = ?',
    )
      .bind(c.req.param('id'), c.get('user').id)
      .run()
    if (!meta.changes) throw new HttpError(404, 'No such comment of yours')
    return c.json({ ok: true })
  })

  /** One note, for highlighting its element on the page it was left on. */
  .get('/feedback/:id', async (c) => {
    const row = await c.env.DB.prepare(
      `SELECT f.id, f.number, f.path, f.selector, f.element_text AS elementText, f.note,
         f.screenshot_key IS NOT NULL AS hasScreenshot, f.created_at AS createdAt,
         u.name AS userName
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id WHERE f.id = ?`,
    )
      .bind(c.req.param('id'))
      .first<Record<string, unknown>>()
    if (!row) throw new HttpError(404, 'No such feedback')
    return c.json({ ...row, hasScreenshot: !!row['hasScreenshot'] })
  })

  /** The screenshot taken with a note. Admin only, like the rest of these routes. */
  .get('/feedback/:id/screenshot', async (c) => {
    const obj = await c.env.FILES.get(`feedback/${c.req.param('id')}.jpg`)
    if (!obj) throw new HttpError(404, 'No screenshot for this feedback')
    return new Response(obj.body, {
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' },
    })
  })

  .patch('/feedback/:id', async (c) => {
    const { status } = await readBody(c, z.object({ status: z.enum(schema.FEEDBACK_STATUSES) }))
    await c.env.DB.prepare(
      `UPDATE feedback SET status = ?, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(status, c.req.param('id'))
      .run()
    return c.json({ ok: true })
  })

  // --- Beta testing updates: what changed, crediting the notes behind it --------

  .get('/updates', async (c) =>
    c.json({ updates: await listBetaUpdates(c.env.DB, c.get('user').id, { admin: true }) }),
  )

  .post('/updates', async (c) => {
    const body = await readBody(c, BetaUpdateBody)
    const id = crypto.randomUUID()
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO beta_updates
           (id, date, kind, title, body, place, path, feedback_ids, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        body.date,
        body.kind,
        body.title,
        body.body?.trim() || null,
        body.place?.trim() || null,
        body.path?.trim() || null,
        JSON.stringify(body.feedbackIds),
        c.get('user').id,
      ),
      resolveNotes(c.env.DB, body.feedbackIds),
    ])
    return c.json({ id }, 201)
  })

  .patch('/updates/:id', async (c) => {
    const body = await readBody(c, BetaUpdateBody)
    const [updated] = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE beta_updates SET date = ?, kind = ?, title = ?, body = ?, place = ?, path = ?,
           feedback_ids = ?, updated_at = datetime('now') WHERE id = ?`,
      ).bind(
        body.date,
        body.kind,
        body.title,
        body.body?.trim() || null,
        body.place?.trim() || null,
        body.path?.trim() || null,
        JSON.stringify(body.feedbackIds),
        c.req.param('id'),
      ),
      resolveNotes(c.env.DB, body.feedbackIds),
    ])
    if (!updated!.meta.changes) throw new HttpError(404, 'No such update')
    return c.json({ ok: true })
  })

  /** Deleting an update leaves its notes resolved; reopen them on the list if needed. */
  .delete('/updates/:id', async (c) => {
    await c.env.DB.prepare('DELETE FROM beta_updates WHERE id = ?').bind(c.req.param('id')).run()
    return c.json({ ok: true })
  })

  // --- Message templates -----------------------------------------------------

  .get('/templates', async (c) => {
    const rows = await db(c)
      .select()
      .from(schema.messageTemplates)
      .orderBy(schema.messageTemplates.kind, schema.messageTemplates.position)
    return c.json({ templates: rows })
  })

  .post('/templates', async (c) => {
    const body = await readBody(c, Template)
    const d = db(c)
    const max = await c.env.DB.prepare(
      'SELECT coalesce(max(position), -1) AS m FROM message_templates WHERE kind = ?',
    )
      .bind(body.kind)
      .first<{ m: number }>()
    const [row] = await d
      .insert(schema.messageTemplates)
      .values({
        kind: body.kind,
        title: body.title,
        publicReason: body.publicReason ?? null,
        body: body.body,
        active: body.active ?? true,
        position: (max?.m ?? -1) + 1,
      })
      .returning()
    return c.json(row, 201)
  })

  .put('/templates/:id', async (c) => {
    const body = await readBody(c, Template.partial())
    const set: Partial<typeof schema.messageTemplates.$inferInsert> = { updatedAt: now() }
    if (body.kind) set.kind = body.kind
    if (body.title) set.title = body.title
    if (body.subject !== undefined) set.subject = body.subject
    if (body.publicReason !== undefined) set.publicReason = body.publicReason
    if (body.body) set.body = body.body
    if (body.active !== undefined) set.active = body.active
    const res = await db(c)
      .update(schema.messageTemplates)
      .set(set)
      .where(eq(schema.messageTemplates.id, c.req.param('id')))
      .returning()
    if (!res.length) throw new HttpError(404, 'No such template')
    return c.json(res[0])
  })

  .post('/templates/reorder', async (c) => {
    const { ids } = await readBody(c, z.object({ ids: z.array(z.string()).min(1).max(200) }))
    await c.env.DB.batch(
      ids.map((id, i) =>
        c.env.DB.prepare('UPDATE message_templates SET position = ? WHERE id = ?').bind(i, id),
      ),
    )
    return c.json({ ok: true })
  })

  .delete('/templates/:id', async (c) => {
    await db(c)
      .delete(schema.messageTemplates)
      .where(eq(schema.messageTemplates.id, c.req.param('id')))
    return c.json({ ok: true })
  })

  // --- Moderation checks -----------------------------------------------------
  // Never deleted: past decisions record results by key. Deactivating hides a check from new
  // reviews; old decisions still show it.

  .get('/checks', async (c) => c.json({ checks: await listChecks(c.env.DB) }))

  .post('/checks', async (c) => {
    const body = await readBody(c, CheckIn)
    const key = await checkKey(c.env.DB, body.label)
    await c.env.DB.prepare(
      `INSERT INTO moderation_checks (key, label, message, active, position)
       VALUES (?, ?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM moderation_checks))`,
    )
      .bind(key, body.label, body.message ?? '', body.active === false ? 0 : 1)
      .run()
    return c.json({ key }, 201)
  })

  .patch('/checks/:key', async (c) => {
    const body = await readBody(c, CheckIn.partial())
    const res = await c.env.DB.prepare(
      `UPDATE moderation_checks SET label = coalesce(?, label), message = coalesce(?, message),
         active = coalesce(?, active), updated_at = datetime('now') WHERE key = ?`,
    )
      .bind(
        body.label ?? null,
        body.message ?? null,
        body.active === undefined ? null : body.active ? 1 : 0,
        c.req.param('key'),
      )
      .run()
    if (!res.meta.changes) throw new HttpError(404, 'No such check')
    return c.json({ ok: true })
  })

  .put('/checks/order', async (c) => {
    const { keys } = await readBody(c, z.object({ keys: z.array(z.string()).min(1).max(100) }))
    await c.env.DB.prepare(
      `UPDATE moderation_checks
       SET position = (SELECT j.key FROM json_each(?) j WHERE j.value = moderation_checks.key)
       WHERE key IN (SELECT value FROM json_each(?))`,
    )
      .bind(JSON.stringify(keys), JSON.stringify(keys))
      .run()
    return c.json({ ok: true })
  })

  // --- Subjects --------------------------------------------------------------

  .get('/subjects', async (c) => {
    const [subjects, counts] = await c.env.DB.batch([
      c.env.DB.prepare(
        'SELECT id, name, parent_id AS parentId, depth, position, active FROM subjects ORDER BY depth, position, name',
      ),
      c.env.DB.prepare(
        'SELECT subject_id AS id, count(*) AS n FROM preprint_subjects GROUP BY subject_id',
      ),
    ])
    const n = new Map((counts!.results as { id: string; n: number }[]).map((r) => [r.id, r.n]))
    return c.json({
      subjects: (subjects!.results as Record<string, unknown>[]).map((s) => ({
        ...s,
        active: !!s['active'],
        count: n.get(s['id'] as string) ?? 0,
      })),
    })
  })

  .post('/subjects', async (c) => {
    const body = await readBody(c, SubjectIn)
    const d = db(c)
    let depth = 0
    if (body.parentId) {
      const [parent] = await d
        .select()
        .from(schema.subjects)
        .where(eq(schema.subjects.id, body.parentId))
      if (!parent) throw new HttpError(404, 'No such parent subject')
      depth = parent.depth + 1
    }
    const max = await c.env.DB.prepare(
      `SELECT coalesce(max(position), -1) AS m FROM subjects WHERE ${body.parentId ? 'parent_id = ?' : 'parent_id IS NULL'}`,
    )
      .bind(...(body.parentId ? [body.parentId] : []))
      .first<{ m: number }>()
    const [row] = await d
      .insert(schema.subjects)
      .values({
        id: `px-${crypto.randomUUID().slice(0, 12)}`,
        name: body.name,
        parentId: body.parentId ?? null,
        depth,
        position: (max?.m ?? -1) + 1,
      })
      .returning()
    return c.json(row, 201)
  })

  .patch('/subjects/:id', async (c) => {
    const body = await readBody(c, SubjectPatch)
    const id = c.req.param('id')
    const d = db(c)
    const [before] = await d.select().from(schema.subjects).where(eq(schema.subjects.id, id))
    if (!before) throw new HttpError(404, 'No such subject')
    await d
      .update(schema.subjects)
      .set({
        ...(body.name ? { name: body.name } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      })
      .where(eq(schema.subjects.id, id))
    let reindexed = 0
    if (body.name && body.name !== before.name) reindexed = await refreshSubjectIndex(c, [id])
    return c.json({ ok: true, reindexed })
  })

  .post('/subjects/reorder', async (c) => {
    const { ids } = await readBody(c, z.object({ ids: z.array(z.string()).min(1).max(300) }))
    await c.env.DB.batch(
      ids.map((id, i) =>
        c.env.DB.prepare('UPDATE subjects SET position = ? WHERE id = ?').bind(i, id),
      ),
    )
    return c.json({ ok: true })
  })

  // --- Member institutions (/about) -------------------------------------------

  .get('/members', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, name, url, position FROM member_institutions ORDER BY position, name',
    ).all()
    return c.json({ members: results })
  })

  .post('/members', async (c) => {
    const body = await readBody(c, MemberIn)
    const id = crypto.randomUUID()
    await c.env.DB.prepare(
      `INSERT INTO member_institutions (id, name, url, position)
       VALUES (?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM member_institutions))`,
    )
      .bind(id, body.name, body.url || null)
      .run()
    return c.json({ id }, 201)
  })

  .patch('/members/:id', async (c) => {
    const body = await readBody(c, MemberIn)
    const r = await c.env.DB.prepare(
      `UPDATE member_institutions SET name = ?, url = ?, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(body.name, body.url || null, c.req.param('id'))
      .run()
    if (!r.meta.changes) throw new HttpError(404, 'No such member institution')
    return c.json({ ok: true })
  })

  .delete('/members/:id', async (c) => {
    await c.env.DB.prepare('DELETE FROM member_institutions WHERE id = ?')
      .bind(c.req.param('id'))
      .run()
    return c.json({ ok: true })
  })

  .post('/members/reorder', async (c) => {
    const { ids } = await readBody(c, z.object({ ids: z.array(z.string()).min(1).max(500) }))
    await c.env.DB.prepare(
      `UPDATE member_institutions
       SET position = (SELECT j.key FROM json_each(?) j WHERE j.value = member_institutions.id)
       WHERE id IN (SELECT value FROM json_each(?))`,
    )
      .bind(JSON.stringify(ids), JSON.stringify(ids))
      .run()
    return c.json({ ok: true })
  })

  // --- Email log -------------------------------------------------------------

  .get('/email', async (c) => {
    const q = c.req.query('q')?.trim()
    const page = intParam(c.req.query('page'), 1, 10_000) || 1
    const per = 50
    const where = q ? 'WHERE to_address LIKE ? OR subject LIKE ?' : ''
    const binds = q ? [`%${q}%`, `%${q}%`] : []
    const [rows, count] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT id, to_address AS toAddress, subject, body, template_name AS templateName,
           entity_type AS entityType, entity_id AS entityId, status, error, sent_at AS sentAt
         FROM email_log ${where} ORDER BY sent_at DESC LIMIT ? OFFSET ?`,
      ).bind(...binds, per, (page - 1) * per),
      c.env.DB.prepare(`SELECT count(*) AS n FROM email_log ${where}`).bind(...binds),
    ])
    return c.json({
      results: rows!.results,
      total: (count!.results[0] as { n: number } | undefined)?.n ?? 0,
      page,
      perPage: per,
      transport: c.env.EMAIL_TRANSPORT,
    })
  })

  // --- Data ------------------------------------------------------------------

  .get('/dumps', async (c) =>
    c.json({ dumps: await listDumps(c.env), years: await dumpYears(c.env) }),
  )

  .post('/dumps/:year', async (c) => {
    const year = Number(c.req.param('year'))
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      throw new HttpError(400, 'Invalid year')
    return c.json(await buildDump(c.env, year, c.env.APP_URL))
  })

  // --- Numbers (M15) ---------------------------------------------------------

  .get('/stats', async (c) => {
    const [queue, flow, kinds, median, mods, recent, totals] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT
           (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native') AS pending,
           (SELECT min(submitted_at) FROM submissions WHERE state = 'pending' AND source = 'native') AS oldestPending,
           (SELECT count(*) FROM submissions WHERE state = 'revisions_requested' AND source = 'native') AS withAuthors,
           (SELECT count(*) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS withdrawalsPending,
           (SELECT count(*) FROM users WHERE role IN ('moderator','admin') AND status = 'active') AS moderators,
           (SELECT count(*) FROM users) AS accounts`,
      ),
      c.env.DB.prepare(
        `SELECT
           sum(submitted_at >= datetime('now','-7 days')) AS submitted7,
           sum(submitted_at >= datetime('now','-30 days')) AS submitted30,
           sum(decided_at >= datetime('now','-7 days')) AS decided7,
           sum(decided_at >= datetime('now','-30 days')) AS decided30
         FROM submissions WHERE state != 'draft' AND source = 'native'`,
      ),
      c.env.DB.prepare(
        `SELECT kind, count(*) AS n FROM events WHERE entity_type = 'submission'
           AND kind IN ('accept','request_revisions','reject','decline')
           AND created_at >= datetime('now','-30 days') GROUP BY kind`,
      ),
      // Hours from submission to the first decision, for decisions in the last 30 days.
      c.env.DB.prepare(
        `SELECT (julianday(e.created_at) - julianday(s.submitted_at)) * 24 AS hours
         FROM events e JOIN submissions s ON s.id = e.entity_id
         WHERE e.entity_type = 'submission' AND e.kind IN ('accept','request_revisions','reject','decline')
           AND e.created_at >= datetime('now','-30 days') AND s.submitted_at IS NOT NULL
         ORDER BY hours`,
      ),
      // Each moderator's decisions, here and on OSF. OSF's are under the OSF people linked to
      // the account (at sign-in through OSF or a verified ORCID, or by an admin), read by actor.
      c.env.DB.prepare(
        `WITH mods AS (SELECT id, name FROM users WHERE role IN ('moderator','admin')),
         actors AS (
           SELECT id AS uid, id AS actor FROM mods
           UNION SELECT p.user_id, p.id FROM people p
             WHERE p.user_id IN (SELECT id FROM mods) AND p.id LIKE 'osf:%'
           UNION SELECT u.id, 'osf:' || u.osf_guid FROM users u
             WHERE u.id IN (SELECT id FROM mods) AND u.osf_guid IS NOT NULL)
         SELECT m.id, m.name,
           (SELECT count(*) FROM actors a WHERE a.uid = m.id AND a.actor LIKE 'osf:%') > 0 AS osfLinked,
           coalesce(d.last30, 0) AS last30, coalesce(d.here, 0) AS here, coalesce(d.osf, 0) AS osf,
           d.lastAt
         FROM mods m LEFT JOIN (
           SELECT a.uid,
             sum(e.kind IN ('accept','request_revisions','reject','decline')
               AND e.created_at >= datetime('now','-30 days')) AS last30,
             sum(e.kind IN ('accept','request_revisions','reject','decline')) AS here,
             sum(e.kind IN ('osf_accept','osf_reject')) AS osf,
             max(e.created_at) AS lastAt
           FROM actors a JOIN events e INDEXED BY events_actor_idx ON e.actor_id = a.actor
           WHERE e.kind IN ('accept','request_revisions','reject','decline','osf_accept','osf_reject')
           GROUP BY a.uid
         ) d ON d.uid = m.id
         ORDER BY last30 DESC, here DESC, osf DESC, m.name COLLATE NOCASE`,
      ),
      c.env.DB.prepare(
        `SELECT date(submitted_at) AS day, count(*) AS n FROM submissions
         WHERE submitted_at >= datetime('now','-30 days') AND source = 'native'
         GROUP BY day ORDER BY day`,
      ),
      // Decisions made here since launch, for the all-time column beside the last 30 days.
      c.env.DB.prepare(
        `SELECT kind, count(*) AS n FROM events WHERE entity_type = 'submission'
           AND kind IN ('accept','request_revisions','reject','decline') GROUP BY kind`,
      ),
    ])
    const byKind = (r: D1Result) =>
      Object.fromEntries((r.results as { kind: string; n: number }[]).map((k) => [k.kind, k.n]))

    const hours = (median!.results as { hours: number }[]).map((r) => r.hours)
    const mid = hours.length ? hours[Math.floor(hours.length / 2)]! : null
    return c.json({
      queue: queue!.results[0],
      flow: flow!.results[0],
      decisions: byKind(kinds!),
      decisionsAllTime: byKind(totals!),
      medianHoursToDecision: mid,
      moderators: (
        mods!.results as {
          id: string
          name: string
          osfLinked: number
          last30: number
          here: number
          osf: number
          lastAt: string | null
        }[]
      ).map((m) => ({ ...m, osfLinked: !!m.osfLinked })),
      submissionsByDay: recent!.results,
    })
  })

  /**
   * The OSF import (tools/osf/build.mjs): its summary, the monthly moderation statistics
   * computed from OSF's review history, the moderator roster, and the provider's settings.
   * Roster entries say whether that moderator already has an account here (by name, since OSF
   * doesn't expose emails).
   */
  .get('/osf', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT key, value, updated_at AS updatedAt FROM osf_records',
    ).all<{ key: string; value: string; updatedAt: string }>()
    const records: Record<string, unknown> = {}
    let importedAt = ''
    for (const r of results) {
      try {
        records[r.key] = JSON.parse(r.value)
      } catch {
        records[r.key] = null
      }
      if (r.updatedAt > importedAt) importedAt = r.updatedAt
    }
    const roster = (records['moderators'] as { name: string }[] | undefined) ?? []
    const names = roster.map((m) => m.name.trim().toLowerCase())
    const existing = names.length
      ? (
          await c.env.DB.prepare(
            `SELECT lower(trim(name)) AS name, role FROM users
             WHERE lower(trim(name)) IN (SELECT value FROM json_each(?))`,
          )
            .bind(JSON.stringify(names))
            .all<{ name: string; role: string }>()
        ).results
      : []
    const roleByName = new Map(existing.map((e) => [e.name, e.role]))
    const live = await c.env.DB.prepare(
      `SELECT count(*) AS n, sum(file_revisions IS NOT NULL) AS withRevisions
       FROM preprint_versions WHERE osf_id IS NOT NULL`,
    ).first<{ n: number; withRevisions: number | null }>()
    const [copies] = (
      await c.env.DB.prepare(
        `SELECT count(*) AS total, sum(status = 'done') AS done, sum(status = 'pending') AS pending,
           sum(status = 'failed') AS failed, sum(status = 'gone') AS gone,
           sum(CASE WHEN status = 'done' THEN size END) AS bytes,
           sum(latest) AS currentTotal, sum(latest AND status = 'done') AS currentDone
         FROM osf_files`,
      ).all<Record<string, number | null>>()
    ).results
    const mirror = await readMirrorState(c.env.DB)
    const [runs, errors] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT started_at AS startedAt, copied, bytes, retried, gone, throttled, note
         FROM mirror_runs ORDER BY id DESC LIMIT 12`,
      ),
      c.env.DB.prepare(
        `SELECT status, error, count(*) AS n FROM osf_files WHERE error IS NOT NULL
         GROUP BY status, error ORDER BY n DESC LIMIT 10`,
      ),
    ])
    return c.json({
      copies: {
        ...copies,
        enabled: c.env.MIRROR_FILES === '1',
        manualPause: !!mirror.manualPause,
        pausedUntil:
          mirror.pausedUntil && mirror.pausedUntil > Date.now() ? mirror.pausedUntil : null,
        lastRunAt: mirror.lastRunAt ?? null,
        runs: runs!.results,
        errors: errors!.results,
      },
      importedAt: importedAt || null,
      summary: records['import_summary'] ?? null,
      monthly: records['moderation_stats'] ?? [],
      weekly: records['moderation_stats_weekly'] ?? [],
      moderators: roster.map((m) => ({
        ...m,
        accountRole: roleByName.get(m.name.trim().toLowerCase()) ?? null,
      })),
      provider: records['provider'] ?? null,
      versions: { imported: live?.n ?? 0, withFileHistory: live?.withRevisions ?? 0 },
    })
  })
