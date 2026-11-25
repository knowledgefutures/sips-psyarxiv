/**
 * Notifications to every author of a submission (crum S15) — not just the submitter, which is
 * what OSF does today. One message per address, each logged in `email_log`.
 *
 * The moderator's message (a canned one, possibly edited) is the body; this adds the link to
 * the relevant page below it. No footer: the message's own sign-off closes it.
 */
import { eq, ne } from 'drizzle-orm'

import * as schema from '~/db/schema'
import { atLeast } from '~/shared/roles'

import type { Db } from './db'
import { escapeHtml, sendEmail } from './email'
import type { WorkerEnv } from './env'

export interface Notice {
  subject: string
  /** Plain text; paragraphs separated by blank lines. */
  body: string
  /** Path on this site the email links to, e.g. `/my/<id>` or `/preprint/<id>`. */
  link?: string
  templateName: string
}

function render(env: WorkerEnv, n: Notice): string {
  const paras = n.body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
  const link = n.link ? `<p><a href="${env.APP_URL}${n.link}">${env.APP_URL}${n.link}</a></p>` : ''
  return `${paras}\n${link}`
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
 * Every author of a posted preprint, about a withdrawal (beta feedback #160): the authors of the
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
    `SELECT id FROM submissions WHERE preprint_id = ? AND state = 'accepted' AND source = 'native'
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
  | 'sys-moderators-new-submission'
  | 'sys-moderators-new-withdrawal'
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

/** Moderators and admins who can act on the queue: each gets one email. */
export async function notifyModerators(d: Db, env: WorkerEnv, n: Notice): Promise<number> {
  const rows = await d
    .select({ email: schema.users.email, role: schema.users.role, status: schema.users.status })
    .from(schema.users)
    .where(ne(schema.users.role, 'author'))
  const to = rows
    .filter((r) => r.status !== 'blocked' && atLeast(r.role, 'moderator'))
    .map((r) => r.email)
  for (const addr of to) await notifyOne(d, env, addr, n)
  return to.length
}
