/**
 * Notifications about submissions. One message per address, each logged in `email_log`.
 *
 * Who hears what (Travis, 2026-12-03): every author once, on the first submit that lists them
 * (`receiptAddresses`); decisions and appeal answers to the submitter and the corresponding
 * author (`decisionAddresses`); withdrawals to every author (`notifyPreprintAuthors`).
 *
 * The moderator's message (a canned one, possibly edited) is the body; this adds the link to
 * the relevant page below it, and any `note` the site adds whatever the message (the DOI line on
 * an acceptance). No footer: the message's own sign-off closes it.
 */
import { eq } from 'drizzle-orm'

import * as schema from '~/db/schema'
import { correspondingIndex } from '~/shared/submission'

import type { Db } from './db'
import { escapeHtml, sendEmail } from './email'
import type { WorkerEnv } from './env'

export interface Notice {
  subject: string
  /** Plain text; paragraphs separated by blank lines. */
  body: string
  /** Path on this site the email links to, e.g. `/my/<id>` or `/preprint/<id>`. */
  link?: string
  /** A line the site adds below the link, whatever message the moderator chose. */
  note?: string
  templateName: string
}

export function render(env: Pick<WorkerEnv, 'APP_URL'>, n: Notice): string {
  const paras = n.body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
  const link = n.link ? `<p><a href="${env.APP_URL}${n.link}">${env.APP_URL}${n.link}</a></p>` : ''
  const note = n.note ? `<p>${escapeHtml(n.note)}</p>` : ''
  return `${paras}\n${link}${note}`
}

/** Distinct addresses: the submitter's account email plus every author with an email. */
export async function authorAddresses(d: Db, submissionId: string): Promise<string[]> {
  const [sub] = await d
    .select({ submitterId: schema.submissions.submitterId })
    .from(schema.submissions)
    .where(eq(schema.submissions.id, submissionId))
  const authors = await d
    .select({ email: schema.submissionAuthors.email })
    .from(schema.submissionAuthors)
    .where(eq(schema.submissionAuthors.submissionId, submissionId))
  const out = new Set<string>()
  if (sub) {
    const [u] = await d
      .select({ email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, sub.submitterId))
    if (u) out.add(u.email.toLowerCase())
  }
  for (const a of authors) if (a.email) out.add(a.email.trim().toLowerCase())
  return [...out]
}

export async function notifyAuthors(
  d: Db,
  env: WorkerEnv,
  submissionId: string,
  n: Notice,
): Promise<number> {
  const to = await authorAddresses(d, submissionId)
  const html = render(env, n)
  for (const addr of to) {
    await sendEmail(d, env, {
      to: addr,
      subject: n.subject,
      html,
      templateName: n.templateName,
      entityType: 'submission',
      entityId: submissionId,
    })
  }
  return to.length
}

/**
 * The submitter's account address and the corresponding author's (the one marked, else the
 * first), each once. Decisions and appeal answers go to these.
 */
export async function decisionAddresses(db: D1Database, submissionId: string): Promise<string[]> {
  const out = new Set<string>()
  const submitter = await db
    .prepare(
      `SELECT u.email FROM submissions s JOIN users u ON u.id = s.submitter_id WHERE s.id = ?`,
    )
    .bind(submissionId)
    .first<{ email: string }>()
  if (submitter?.email) out.add(submitter.email.trim().toLowerCase())
  const { results: authors } = await db
    .prepare(
      `SELECT coalesce(nullif(trim(sa.email), ''), u.email) AS email, sa.corresponding
       FROM submission_authors sa LEFT JOIN users u ON u.id = sa.user_id
       WHERE sa.submission_id = ? ORDER BY sa.position`,
    )
    .bind(submissionId)
    .all<{ email: string | null; corresponding: number }>()
  const corresponding =
    authors[correspondingIndex(authors.map((a) => ({ corresponding: !!a.corresponding })))]
  if (corresponding?.email) out.add(corresponding.email.trim().toLowerCase())
  return [...out]
}

/** The most co-authors one submit mails; the rest are logged as held. */
export const MAX_COAUTHOR_RECEIPTS = 50

/** The receipts a submit sends co-authors (`systemNotice` ids, logged as `template_name`). */
const RECEIPT_TEMPLATES = ['sys-submission-received', 'sys-version-received']

/**
 * Submissions whose mail counts as already telling someone about this one: those it was copied
 * from (Submit again, a granted appeal; `created` events), and every submission of the same
 * preprint.
 */
const FAMILY = `
  WITH RECURSIVE lineage(id) AS (
    SELECT ?1
    UNION
    SELECT coalesce(json_extract(e.data, '$.from'), json_extract(e.data, '$.appealOf'))
    FROM events e JOIN lineage l ON e.entity_id = l.id
    WHERE e.entity_type = 'submission' AND e.kind = 'created'
      AND coalesce(json_extract(e.data, '$.from'), json_extract(e.data, '$.appealOf')) IS NOT NULL
  ),
  family(id) AS (
    SELECT id FROM lineage
    UNION
    SELECT s.id FROM submissions s JOIN submissions me ON me.preprint_id = s.preprint_id
    WHERE me.id = ?1
  )`

/**
 * Who gets the receipt for a submit or resubmit by `actorEmail`. The submitter and whoever
 * submitted always. On a submit, also each co-author not yet told: no mail sent to them about
 * this submission or its family (FAMILY), and, on a new version, not already an author of the
 * preprint (its people, by catalog person), so a version reaches only the authors added since.
 * A resubmit after revisions reaches no co-author. At most MAX_COAUTHOR_RECEIPTS co-authors
 * over the submission's life, counting those already sent one about it: the rest come back as
 * `held`. Without that, taking it back and submitting again reached the next 50 each time.
 */
export async function receiptAddresses(
  db: D1Database,
  submissionId: string,
  action: 'submit' | 'resubmit',
  actorEmail: string,
): Promise<{ to: string[]; held: string[] }> {
  const to = new Set<string>([actorEmail.trim().toLowerCase()])
  const submitter = await db
    .prepare(
      `SELECT u.email FROM submissions s JOIN users u ON u.id = s.submitter_id WHERE s.id = ?`,
    )
    .bind(submissionId)
    .first<{ email: string }>()
  const submitterEmail = submitter?.email?.trim().toLowerCase()
  if (submitterEmail) to.add(submitterEmail)
  if (action === 'resubmit') return { to: [...to], held: [] }

  const { results } = await db
    .prepare(
      `${FAMILY},
      told(addr) AS (
        SELECT lower(trim(to_address)) FROM email_log
        WHERE status = 'sent' AND entity_type = 'submission' AND entity_id IN (SELECT id FROM family)
      ),
      on_record(person_id) AS (
        SELECT pa.person_id FROM preprint_authors pa
        JOIN submissions me ON me.preprint_id = pa.preprint_id WHERE me.id = ?1
        UNION
        SELECT va.person_id FROM version_authors va
        JOIN preprint_versions pv ON pv.id = va.version_id
        JOIN submissions me ON me.preprint_id = pv.preprint_id WHERE me.id = ?1
      )
      SELECT lower(trim(sa.email)) AS email FROM submission_authors sa
      WHERE sa.submission_id = ?1 AND trim(coalesce(sa.email, '')) <> ''
        AND lower(trim(sa.email)) NOT IN (SELECT addr FROM told)
        AND (sa.person_id IS NULL OR sa.person_id NOT IN (SELECT person_id FROM on_record))
      ORDER BY sa.position`,
    )
    .bind(submissionId)
    .all<{ email: string }>()
  const coauthors = [...new Set(results.map((r) => r.email))].filter((a) => !to.has(a))
  const { results: sent } = await db
    .prepare(
      `SELECT DISTINCT lower(trim(to_address)) AS addr FROM email_log
       WHERE entity_type = 'submission' AND entity_id = ? AND status = 'sent'
         AND template_name IN (${RECEIPT_TEMPLATES.map(() => '?').join(', ')})`,
    )
    .bind(submissionId, ...RECEIPT_TEMPLATES)
    .all<{ addr: string }>()
  // Every address sent a receipt but the submitter's: a co-author with edit access who presses
  // Submit is still one of the 50, or each such co-author would free a place.
  const used = sent.filter((r) => r.addr !== submitterEmail).length
  const room = Math.max(0, MAX_COAUTHOR_RECEIPTS - used)
  for (const a of coauthors.slice(0, room)) to.add(a)
  return { to: [...to], held: coauthors.slice(room) }
}

/** `n` to each of `to`, about a submission. `held` addresses are logged, not sent. */
export async function notifyAddresses(
  d: Db,
  env: WorkerEnv,
  submissionId: string,
  to: string[],
  n: Notice,
  held: string[] = [],
): Promise<number> {
  const html = render(env, n)
  const base = {
    subject: n.subject,
    html,
    templateName: n.templateName,
    entityType: 'submission',
    entityId: submissionId,
  }
  for (const addr of to) await sendEmail(d, env, { ...base, to: addr })
  for (const addr of held) {
    await sendEmail(d, env, {
      ...base,
      to: addr,
      hold: `Over ${MAX_COAUTHOR_RECEIPTS} co-authors: recorded, not sent`,
    })
  }
  return to.length
}

/**
 * Every author of a posted preprint, about a withdrawal: the authors of the
 * submission it was last accepted from, and `also` (the requester), each once. A preprint
 * imported from OSF has no such submission, so only `also` hears.
 */
export async function notifyPreprintAuthors(
  d: Db,
  env: WorkerEnv,
  preprintId: string,
  n: Notice,
  entity: { type: string; id: string },
  also: string | null,
): Promise<number> {
  const sub = await env.DB.prepare(
    `SELECT id FROM submissions WHERE preprint_id = ? AND state = 'accepted'
     ORDER BY decided_at DESC LIMIT 1`,
  )
    .bind(preprintId)
    .first<{ id: string }>()
  const to = new Set(sub ? await authorAddresses(d, sub.id) : [])
  if (also) to.add(also.trim().toLowerCase())
  const html = render(env, n)
  for (const addr of to) {
    await sendEmail(d, env, {
      to: addr,
      subject: n.subject,
      html,
      templateName: n.templateName,
      entityType: entity.type,
      entityId: entity.id,
    })
  }
  return to.size
}

/** One address (a single user). */
export async function notifyOne(
  d: Db,
  env: WorkerEnv,
  to: string,
  n: Notice,
  entity?: { type: string; id: string },
): Promise<void> {
  await sendEmail(d, env, {
    to,
    subject: n.subject,
    html: render(env, n),
    templateName: n.templateName,
    ...(entity ? { entityType: entity.type, entityId: entity.id } : {}),
  })
}

/** `{{title}}`-style placeholders in a canned message, filled before the moderator edits it. */
export function fillTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
}

/** The ids of the site's own emails (seeded in migration 0008, edited under Staff → Message templates). */
export type SystemEmail =
  | 'sys-submission-received'
  | 'sys-version-received'
  | 'sys-resubmission-received'
  | 'sys-withdrawal-received'
  | 'sys-moderator-added'
  | 'sys-beta-tester-added'

/**
 * A system email's subject and body, filled. An admin's edit wins; a retired or missing template
 * falls back to `fallback`, so a send never fails for want of text.
 */
export async function systemNotice(
  d: Db,
  id: SystemEmail,
  vars: Record<string, string>,
  fallback: { subject: string; body: string },
  link?: string,
): Promise<Notice> {
  const [t] = await d
    .select({
      subject: schema.messageTemplates.subject,
      body: schema.messageTemplates.body,
      active: schema.messageTemplates.active,
    })
    .from(schema.messageTemplates)
    .where(eq(schema.messageTemplates.id, id))
  const use = t?.active ? { subject: t.subject || fallback.subject, body: t.body } : fallback
  return {
    subject: fillTemplate(use.subject, vars),
    body: fillTemplate(use.body, vars),
    ...(link ? { link } : {}),
    templateName: id,
  }
}
