/**
 * Outbound mail.
 *
 * Two transports, chosen by `EMAIL_TRANSPORT`:
 *
 *  - `cloudflare` (production) — the Workers `send_email` binding. No API key; `EMAIL_FROM`
 *    must sit on the onboarded `notify.psyarxiv.org` or the send is rejected.
 *  - `log` — writes to the email log and console and sends nothing. Local dev uses it, so
 *    nothing can mail a real author by accident. The templates in `EMAIL_SEND_TEMPLATES`
 *    (invitations an admin sends) still go out for real, except on localhost.
 *
 * Every send is logged, success or not, and a failure is logged rather than thrown: an
 * editor's decision must not be lost because mail had a bad minute.
 */
import * as schema from '~/db/schema'

import type { Db } from '../db'
import type { WorkerEnv } from '../env'
import { now } from '../http'

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text?: string
  /** For the log, so the dashboard can group by template. */
  templateName?: string
  entityType?: string
  entityId?: string
  /** Record the message with this reason and send nothing. */
  hold?: string
}

export interface SendResult {
  status: 'sent' | 'failed' | 'skipped'
  error?: string
}

interface EmailTransport {
  send(msg: EmailMessage, from: string, replyTo?: string): Promise<SendResult>
}

class LogTransport implements EmailTransport {
  async send(msg: EmailMessage): Promise<SendResult> {
    console.log(`[email:log] to=${msg.to} subject=${JSON.stringify(msg.subject)}`)
    return { status: 'skipped' }
  }
}

/**
 * The Workers binding. `to` takes one address at a time. A plain-text part always goes with
 * the HTML — some clients show only text, and its absence costs deliverability.
 */
class CloudflareTransport implements EmailTransport {
  constructor(private env: WorkerEnv) {}

  async send(msg: EmailMessage, from: string, replyTo?: string): Promise<SendResult> {
    try {
      // `EMAIL_FROM` is authored as "Name <addr>"; the binding wants them separately.
      const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from)
      const address = match ? match[2]! : from.trim()
      const name = match ? match[1] : undefined

      await this.env.EMAIL.send({
        to: msg.to,
        from: name ? { email: address, name } : address,
        // One line: a title can hold line breaks, and a header must not.
        subject: msg.subject.replace(/\s+/g, ' ').trim(),
        html: msg.html,
        text: msg.text ?? stripHtml(msg.html),
        ...(replyTo ? { replyTo } : {}),
      })
      return { status: 'sent' }
    } catch (err) {
      return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
    }
  }
}

/**
 * `EMAIL_SEND_TEMPLATES` lists templates that go out for real even while `EMAIL_TRANSPORT` is
 * `log`: invitations to people an admin adds by hand. Everything else (notices to co-authors
 * that reviewers type in, decisions) stays logged. Never on localhost.
 */
export function sendsForReal(
  env: Pick<WorkerEnv, 'EMAIL_TRANSPORT' | 'EMAIL_SEND_TEMPLATES' | 'APP_URL'>,
  templateName: string | undefined,
): boolean {
  if (env.EMAIL_TRANSPORT === 'cloudflare') return true
  if (!templateName || /localhost|127\.0\.0\.1/.test(env.APP_URL)) return false
  return (env.EMAIL_SEND_TEMPLATES ?? '')
    .split(',')
    .map((t) => t.trim())
    .includes(templateName)
}

function emailTransport(env: WorkerEnv, templateName: string | undefined): EmailTransport {
  return sendsForReal(env, templateName) ? new CloudflareTransport(env) : new LogTransport()
}

/**
 * Domains reserved (RFC 2606, RFC 6761, and EDUCAUSE's example.edu) so that they can never
 * receive mail. Anything addressed to one is a placeholder; sending it only earns a bounce.
 */
const UNDELIVERABLE =
  /@(?:[\w-]+\.)*(?:example\.(?:com|net|org|edu)|test|invalid|localhost|example)$/i

export function isUndeliverable(address: string): boolean {
  return UNDELIVERABLE.test(address.trim())
}

export async function sendEmail(d: Db, env: WorkerEnv, msg: EmailMessage): Promise<SendResult> {
  const from = env.EMAIL_FROM || 'PsyArXiv <noreply@notify.psyarxiv.org>'
  const result = msg.hold
    ? ({ status: 'skipped', error: msg.hold } satisfies SendResult)
    : isUndeliverable(msg.to)
      ? ({ status: 'skipped', error: 'Reserved domain: recorded, not sent' } satisfies SendResult)
      : await emailTransport(env, msg.templateName).send(msg, from, env.EMAIL_REPLY_TO || undefined)

  await recordEmail(d, from, msg, result)
  return result
}

/**
 * One row in the email log. sendEmail writes it for mail this Worker sends; invitations, which
 * KF Auth sends (../invitations.ts), write it themselves so the log shows every message.
 */
export async function recordEmail(
  d: Db,
  from: string,
  msg: EmailMessage,
  result: SendResult,
): Promise<void> {
  try {
    await d.insert(schema.emailLog).values({
      toAddress: msg.to,
      fromAddress: from,
      subject: msg.subject,
      body: msg.html,
      templateName: msg.templateName ?? null,
      entityType: msg.entityType ?? null,
      entityId: msg.entityId ?? null,
      status: result.status,
      error: result.error ?? null,
      sentAt: now(),
    })
  } catch (err) {
    console.error('[email] failed to write email_log', err)
  }
}

/** `{{name}}` interpolation. Values are HTML-escaped; unknown placeholders render empty. */
export function interpolate(template: string, vars: Record<string, string>, html = true): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
    const value = vars[key] ?? ''
    return html ? escapeHtml(value) : value
  })
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
