/**
 * Invitations to people an admin adds by hand (beta testers, moderators), sent by KF Auth.
 *
 * KF Auth's client invitations (kf-console `conventions/auth.md`, "Client invitations"): this
 * Worker asks, with its own OIDC client credentials, for an invitation to an address, and hands
 * over the subject and HTML body. KF emails the person a single-use 14-day link and never gives
 * it to us. Following it creates a verified, passwordless KF account for a new address (or
 * sends an existing account to ordinary sign-in), then returns them to our `/auth/login` with
 * `login_hint`, and they arrive signed in; the `users` row the admin made is adopted by email.
 *
 * The text is the system template an admin edits under Admin → Message templates. Which
 * templates go through KF, and so carry a link, is fixed here, not in the editor. In the body,
 * `{{invitation_url}}` becomes a link; without it KF adds an "Accept invitation" button. Every
 * other link KF allows must be on this site's origin or `mailto:`, and we add none.
 *
 * Each send is an `email_log` row and an `events` row (entity `user`) with KF's invitation id,
 * so unticking Beta tester can revoke a pending link. Never called from localhost.
 */
import type { Db } from './db'
import { escapeHtml, recordEmail } from './email'
import type { AppContext, WorkerEnv } from './env'
import { logEvent } from './events'
import { systemNotice } from './notify'

/** The templates KF sends, each with where the person lands once they accept. */
export const INVITATIONS = {
  'sys-beta-tester-added': { returnTo: '/' },
  'sys-moderator-added': { returnTo: '/moderation' },
} as const
export type InvitationTemplate = keyof typeof INVITATIONS

export interface InvitationResult {
  sent: boolean
  /** Why not, in words an admin can act on. */
  error?: string
  id?: string
}

const FALLBACK: Record<InvitationTemplate, { subject: string; body: string }> = {
  'sys-beta-tester-added': {
    subject: 'You are invited to test the new PsyArXiv',
    body: 'Dear {{recipientName}},\n\nYou have been invited to test the new PsyArXiv, which is in testing and not yet public.\n\n{{invitation_url}}\n\nOnce you are signed in, use the Beta testing feedback control in the bottom-right corner of each page to send us notes.',
  },
  'sys-moderator-added': {
    subject: 'You have been added as a PsyArXiv moderator',
    body: 'Dear {{recipientName}},\n\nYou have been added as a moderator of PsyArXiv.\n\n{{invitation_url}}\n\nOnce you are signed in, the moderation queue is under Moderation.',
  },
}

/**
 * The template's plain text as HTML paragraphs. `{{invitation_url}}` survives escaping and is
 * turned into a link for KF to fill.
 */
export function invitationHtml(body: string): string {
  return body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
    .replaceAll(
      '{{invitation_url}}',
      '<a href="{{invitation_url}}">Accept the invitation and sign in</a>',
    )
}

const isLocal = (env: WorkerEnv) => /localhost|127\.0\.0\.1/.test(env.APP_URL)
const auth = (env: WorkerEnv) => `Basic ${btoa(`${env.OIDC_CLIENT_ID}:${env.OIDC_CLIENT_SECRET}`)}`
/** knowledgefutures.org's browser check refuses requests without a recognisable agent. */
const headers = (env: WorkerEnv) => ({
  Authorization: auth(env),
  'User-Agent': `PsyArXiv (${env.APP_URL})`,
})

/** KF's answer, as something to show the admin. */
function explain(status: number, error: string | undefined): string {
  if (status === 401) return 'KF Auth did not accept this site’s client credentials'
  if (status === 403 && /not enabled/i.test(error ?? ''))
    return 'invitations are not enabled for PsyArXiv in KF Auth yet'
  if (status === 403) return 'KF Auth cannot invite this address'
  if (status === 404) return 'KF Auth does not offer invitations yet'
  if (status === 429) return 'too many invitations right now; try again later'
  if (status === 502) return 'KF Auth could not send the email; try again'
  return error ? `KF Auth: ${error}` : `KF Auth answered ${status}`
}

export async function sendInvitation(
  c: AppContext,
  d: Db,
  opts: {
    template: InvitationTemplate
    userId: string
    email: string
    name: string
  },
): Promise<InvitationResult> {
  const { template, userId, email } = opts
  // A name made from the address reads oddly in a greeting and prefills nothing useful.
  const realName = opts.name && opts.name !== email.split('@')[0] ? opts.name : ''
  const notice = await systemNotice(
    d,
    template,
    { recipientName: realName || email, email, invitation_url: '{{invitation_url}}' },
    FALLBACK[template],
  )
  const html = invitationHtml(notice.body)
  const from = 'KF Auth on behalf of PsyArXiv'
  const log = (result: { status: 'sent' | 'failed' | 'skipped'; error?: string }) =>
    recordEmail(
      d,
      from,
      {
        to: email,
        subject: notice.subject,
        html,
        templateName: template,
        entityType: 'user',
        entityId: userId,
      },
      result,
    )

  if (isLocal(c.env)) {
    await log({ status: 'skipped', error: 'Local development: not sent to KF Auth' })
    return { sent: false, error: 'not sent from local development' }
  }

  let res: Response
  try {
    res = await fetch(`${c.env.OIDC_ISSUER_URL}/api/client/invitations`, {
      method: 'POST',
      headers: { ...headers(c.env), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        ...(realName ? { name: realName } : {}),
        return_to: `${c.env.APP_URL}/auth/login?returnTo=${encodeURIComponent(INVITATIONS[template].returnTo)}`,
        subject: notice.subject,
        html,
        ...(c.env.EMAIL_REPLY_TO ? { reply_to: c.env.EMAIL_REPLY_TO } : {}),
      }),
    })
  } catch (err) {
    const error = `KF Auth could not be reached (${err instanceof Error ? err.message : String(err)})`
    await log({ status: 'failed', error })
    return { sent: false, error }
  }

  const body = (await res.json().catch(() => ({}))) as {
    id?: string
    expires_at?: string
    error?: string
  }
  if (res.status !== 201 || !body.id) {
    const error = explain(res.status, body.error)
    await log({ status: 'failed', error: `${res.status}: ${body.error ?? error}` })
    return { sent: false, error }
  }
  await log({ status: 'sent' })
  await logEvent(d, {
    entityType: 'user',
    entityId: userId,
    actorId: c.get('user')?.id ?? null,
    kind: 'invitation_sent',
    data: { template, kfInvitationId: body.id, expiresAt: body.expires_at ?? null },
  })
  return { sent: true, id: body.id }
}

/**
 * Withdraw the user's latest pending invitation of this kind, if KF still holds one. Best
 * effort: an accepted or expired invitation is left as it is, and a failure only logs.
 */
export async function revokeInvitation(
  c: AppContext,
  d: Db,
  userId: string,
  template: InvitationTemplate,
): Promise<void> {
  if (isLocal(c.env)) return
  const row = await c.env.DB.prepare(
    `SELECT json_extract(data, '$.kfInvitationId') AS id FROM events
     WHERE entity_type = 'user' AND entity_id = ? AND kind = 'invitation_sent'
       AND json_extract(data, '$.template') = ?
     ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(userId, template)
    .first<{ id: string | null }>()
  if (!row?.id) return
  try {
    const res = await fetch(`${c.env.OIDC_ISSUER_URL}/api/client/invitations/${row.id}`, {
      method: 'DELETE',
      headers: headers(c.env),
    })
    if (res.ok) {
      await logEvent(d, {
        entityType: 'user',
        entityId: userId,
        actorId: c.get('user')?.id ?? null,
        kind: 'invitation_revoked',
        data: { template, kfInvitationId: row.id },
      })
    }
  } catch (err) {
    console.warn('[invitations] revoke failed', err)
  }
}
