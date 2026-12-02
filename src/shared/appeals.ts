/**
 * An author's appeal of a rejection (beta feedback #197, #196; Travis, 2026-12-02). Rules shared
 * by the Worker and the author's page:
 *
 *  - Only a rejection: a decline is not eligible for appeal.
 *  - Within 30 days of the decision, OSF-era rejections included.
 *  - One appeal per decision: once asked, the answer (denied, or granted and reopened) stands
 *    until a new decision.
 *
 * Asking sends nothing to the moderators: it waits under Staff → Submissions, Appeal requests,
 * with a count in the sidebar, where an admin reopens it or turns it down.
 */
import type { AppealState, SubmissionState } from '~/db/schema'

export const APPEAL_DAYS = 30

export interface AppealFacts {
  state: SubmissionState
  appealState: AppealState | null
  decidedAt: string | null
  now?: Date
}

export type AppealRule =
  | { ok: true; until: string }
  | { ok: false; reason: string; status: AppealState | 'closed' | 'not_eligible' }

function parse(at: string): Date {
  return new Date(at.includes('T') ? at : at.replace(' ', 'T') + 'Z')
}

export function appealRule(f: AppealFacts): AppealRule {
  if (f.appealState === 'requested') {
    return { ok: false, status: 'requested', reason: 'Your appeal is with the moderators.' }
  }
  if (f.appealState === 'denied') {
    return { ok: false, status: 'denied', reason: 'This decision has already been appealed.' }
  }
  if (f.appealState === 'granted') {
    return { ok: false, status: 'granted', reason: 'This decision has already been appealed.' }
  }
  if (f.state === 'declined') {
    return { ok: false, status: 'not_eligible', reason: 'A decline is not eligible for appeal.' }
  }
  if (f.state !== 'rejected' || !f.decidedAt) {
    return { ok: false, status: 'not_eligible', reason: 'Only a rejection can be appealed.' }
  }
  const decided = parse(f.decidedAt)
  const until = new Date(decided.getTime() + APPEAL_DAYS * 86_400_000)
  if ((f.now ?? new Date()) > until) {
    return {
      ok: false,
      status: 'closed',
      reason: `Appeals are open for ${APPEAL_DAYS} days after the decision.`,
    }
  }
  return { ok: true, until: until.toISOString() }
}
