/**
 * Bot deterrents on submit (beta feedback #152, crum S17 and M11). Sign-in and the ORCID
 * requirement already stand in the way; these add:
 *
 *  - a daily cap per account: new submissions and new versions sent in the last 24 hours. Each
 *    one emails every listed author, so the cap also bounds what one account can mail. Newer
 *    accounts get a lower cap; resubmitting after revisions doesn't count.
 *  - Cloudflare Turnstile on the submit button, when `TURNSTILE_SECRET_KEY` is set (and the
 *    matching `TURNSTILE_SITE_KEY`, which the page reads from /api/context). Off until then.
 */
import type { UserRow, WorkerEnv } from '../env'
import { HttpError } from '../http'

export const DAILY_SUBMISSIONS = 5
export const NEW_ACCOUNT_DAILY_SUBMISSIONS = 2
const NEW_ACCOUNT_DAYS = 7

export function dailyLimitFor(createdAt: string, at = Date.now()): number {
  const created = new Date(createdAt.replace(' ', 'T') + 'Z').getTime()
  return at - created < NEW_ACCOUNT_DAYS * 86_400_000
    ? NEW_ACCOUNT_DAILY_SUBMISSIONS
    : DAILY_SUBMISSIONS
}

/** Refuse a submit past the account's daily cap. Moderators and admins are exempt. */
export async function checkDailyLimit(env: WorkerEnv, user: UserRow): Promise<void> {
  if (user.role !== 'author') return
  const limit = dailyLimitFor(user.createdAt)
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM submissions WHERE submitter_id = ?
       AND submitted_at >= datetime('now', '-1 day') AND source = 'native'`,
  )
    .bind(user.id)
    .first<{ n: number }>()
  if ((row?.n ?? 0) >= limit) {
    throw new HttpError(
      429,
      `You have submitted ${limit} preprints in the last 24 hours, the most one account can send in a day. Your submission is saved; please submit it tomorrow, or write to psyarxiv@improvingpsych.org if you need more.`,
    )
  }
}

type TurnstileEnv = WorkerEnv & { TURNSTILE_SECRET_KEY?: string }

/** Check a Turnstile token with Cloudflare, when Turnstile is set up; otherwise a no-op. */
export async function verifyTurnstile(
  env: TurnstileEnv,
  token: string | undefined,
  ip: string | undefined,
): Promise<void> {
  const secret = env.TURNSTILE_SECRET_KEY
  if (!secret) return
  if (!token) throw new HttpError(400, 'Please complete the check above the Submit button.')
  const form = new FormData()
  form.append('secret', secret)
  form.append('response', token)
  if (ip) form.append('remoteip', ip)
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  })
  const out = (await res.json().catch(() => ({}))) as { success?: boolean }
  if (!out.success) {
    throw new HttpError(400, 'The check above the Submit button failed. Please try it again.')
  }
}
