import { isModerator } from '~/shared/roles'
import { msSince } from '~/shared/sql-time'

/**
 * Bot deterrents on submit. Sign-in and the ORCID
 * requirement already stand in the way; these add:
 *
 *  - a daily cap per account: new submissions and new versions sent in the last 24 hours. Each
 *    one emails every listed author, so the cap also bounds what one account can mail. Newer
 *    accounts get a lower cap; resubmitting after revisions doesn't count.
 *  - a daily cap on uploaded files, which stay in the file store.
 *  - Cloudflare Turnstile on the submit button, when `TURNSTILE_SECRET_KEY` is set (and the
 *    matching `TURNSTILE_SITE_KEY`, which the page reads from /api/context). Off until then.
 */
import type { UserRow, WorkerEnv } from '../env'
import { HttpError } from '../http'

export const DAILY_SUBMISSIONS = 5
export const NEW_ACCOUNT_DAILY_SUBMISSIONS = 2
const NEW_ACCOUNT_DAYS = 7

export function dailyLimitFor(createdAt: string, at = Date.now()): number {
  return msSince(createdAt, at) < NEW_ACCOUNT_DAYS * 86_400_000
    ? NEW_ACCOUNT_DAILY_SUBMISSIONS
    : DAILY_SUBMISSIONS
}

/**
 * Refuse a submit past the daily cap of the submission's submitter, whoever presses the button.
 * It counts submits, not submissions: take back to edit keeps the row, so counting rows let one
 * draft be submitted, taken back and submitted again without limit, mailing its authors each
 * time. Moderators and admins are exempt.
 */
export async function checkDailyLimit(
  env: WorkerEnv,
  user: UserRow,
  submitterId: string = user.id,
): Promise<void> {
  if (user.role !== 'author') return
  const row = await env.DB.prepare(
    `SELECT
       (SELECT count(*) FROM events e
        WHERE e.entity_type = 'submission' AND e.kind = 'submitted'
          AND e.entity_id IN (SELECT id FROM submissions WHERE submitter_id = ?1 AND source = 'native')
          AND e.created_at >= datetime('now', '-1 day')) AS n,
       (SELECT created_at FROM users WHERE id = ?1) AS createdAt`,
  )
    .bind(submitterId)
    .first<{ n: number; createdAt: string | null }>()
  const limit = dailyLimitFor(row?.createdAt ?? user.createdAt)
  if ((row?.n ?? 0) >= limit) {
    throw new HttpError(
      429,
      `Submissions from this account have been sent ${limit} times in the last 24 hours, the most allowed in a day. This one is saved; please submit it tomorrow, or write to psyarxiv@improvingpsych.org if you need more.`,
    )
  }
}

export const OPEN_DRAFTS = 50

/**
 * Refuse a new draft past `OPEN_DRAFTS` unfinished ones. Starting a draft needs only a
 * sign-in, and each can list other people as co-authors, whose My preprints then shows it.
 * Moderators and admins are exempt.
 */
export async function checkDraftLimit(env: WorkerEnv, user: UserRow): Promise<void> {
  if (user.role !== 'author') return
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM submissions WHERE submitter_id = ? AND state = 'draft'`,
  )
    .bind(user.id)
    .first<{ n: number }>()
  if ((row?.n ?? 0) >= OPEN_DRAFTS) {
    throw new HttpError(
      429,
      `You have ${OPEN_DRAFTS} unfinished drafts, the most one account can keep. Submit or cancel one under My preprints to start another.`,
    )
  }
}

export const DAILY_UPLOADS = 20

/**
 * Note an upload before its file is stored, and refuse it past `DAILY_UPLOADS` by this account in
 * 24 hours, whichever submission each was for. Count and insert are one statement, so uploads
 * sent together are all counted. Returns the event to finish with `finishUpload`; one that is
 * never finished still counts. Moderators and admins are exempt.
 */
export async function startUpload(
  env: WorkerEnv,
  user: Pick<UserRow, 'id' | 'role'>,
  submissionId: string,
): Promise<string> {
  const id = crypto.randomUUID()
  const res = await env.DB.prepare(
    `INSERT INTO events (id, entity_type, entity_id, actor_id, kind)
     SELECT ?1, 'submission', ?2, ?3, 'upload_started'
     WHERE ?4 OR (SELECT count(*) FROM events INDEXED BY events_actor_idx
       WHERE actor_id = ?3 AND kind IN ('upload_started', 'file_uploaded')
         AND created_at >= datetime('now', '-1 day')) < ?5`,
  )
    .bind(id, submissionId, user.id, isModerator(user.role) ? 1 : 0, DAILY_UPLOADS)
    .run()
  if (!res.meta.changes) {
    throw new HttpError(
      429,
      `This account has uploaded ${DAILY_UPLOADS} files in the last 24 hours, the most allowed in a day. The rest of the submission is saved; please upload the file tomorrow, or write to psyarxiv@improvingpsych.org if you need more.`,
    )
  }
  return id
}

/** The upload is on the submission: its event says so, with the file's details. */
export async function finishUpload(
  env: WorkerEnv,
  eventId: string,
  data: Record<string, unknown>,
): Promise<void> {
  await env.DB.prepare(`UPDATE events SET kind = 'file_uploaded', data = ? WHERE id = ?`)
    .bind(JSON.stringify(data), eventId)
    .run()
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
    signal: AbortSignal.timeout(8000),
  }).catch(() => null)
  if (!res) throw new HttpError(503, 'The check could not be verified just now. Please try again.')
  const out = (await res.json().catch(() => ({}))) as { success?: boolean }
  if (!out.success) {
    throw new HttpError(400, 'The check above the Submit button failed. Please try it again.')
  }
}
