/**
 * Notifications to every author of a submission (crum S15) — not just the submitter, which is
 * what OSF does today. One message per address, each logged in `email_log`.
 *
 * The moderator's message (a canned one, possibly edited) is the body; this wraps it with the
 * title, a link and a footer.
 */
import { eq } from 'drizzle-orm'

import * as schema from '~/db/schema'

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
  const link = n.link
    ? `<p><a href="${env.APP_URL}${n.link}">${env.APP_URL}${n.link}</a></p>`
    : ''
  return `${paras}\n${link}\n<p style="color:#666;font-size:12px">PsyArXiv · the preprint server for the psychological sciences</p>`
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

/** One address (a withdrawal requester, a single user). */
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
