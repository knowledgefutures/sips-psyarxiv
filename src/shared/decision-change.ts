/**
 * Changing a decision after it was taken: a moderator who clicked the
 * wrong outcome, or one an admin overrules. The rules, shared by the Worker (which enforces them)
 * and the review screen (which offers the change):
 *
 *  - Moderators may change their own decisions; admins any.
 *  - Only the standing decision of a submission decided here, while it is still in that state:
 *    accepted, revisions requested (before the authors resubmit), rejected or declined.
 *  - An accept can be changed only while nothing has gone to Crossref: the version's DOI not
 *    yet sent to Doily, the version still the latest and public, and no newer version in
 *    progress. After that the way back is a withdrawal. DOIs are not held back for this.
 *
 * The new outcome is any other moderator decision, with its usual message and checks, and a
 * note for the record saying why it changed.
 */
import type { Role, SubmissionState } from '~/db/schema'

import { isAdmin } from './roles'
import { parseSqlTime } from './sql-time'
import { MODERATOR_DECISIONS, type SubmissionAction } from './workflow'

/** The moderator decision that leads to each decided state. */
export const ACTION_FOR_STATE: Partial<Record<SubmissionState, SubmissionAction>> = {
  accepted: 'accept',
  revisions_requested: 'request_revisions',
  rejected: 'reject',
  declined: 'decline',
}

/** Event kinds that record a moderator's decision on a submission. */
export const DECISION_EVENT_KINDS = ['accept', 'request_revisions', 'reject', 'decline'] as const

/**
 * Where an accepted version's DOI stands: `none` (no row), `unsent` (asked for, nothing sent to
 * Doily yet), `sending` (a sweep has it in hand this minute), `sent` (Doily has it).
 */
export type DoiProgress = 'none' | 'unsent' | 'sending' | 'sent'

export interface ChangeFacts {
  role: Role
  userId: string
  source: 'native' | 'osf'
  state: SubmissionState
  decidedBy: string | null
  /** Only for an accepted submission: */
  accepted?: {
    /** The preprint is still public (not withdrawn or removed). */
    published: boolean
    /** This submission's version is the preprint's current one. */
    latest: boolean
    /** Another submission (a new version) is open against the preprint. */
    newerOpen: boolean
    /** The authors have asked to withdraw it, and nobody has answered yet. */
    withdrawalOpen?: boolean
    doi: DoiProgress
  }
}

export type ChangeRule = { ok: true; targets: SubmissionAction[] } | { ok: false; reason: string }

export function changeRule(f: ChangeFacts): ChangeRule {
  if (f.source !== 'native') return { ok: false, reason: 'Decided on OSF.' }
  const current = ACTION_FOR_STATE[f.state]
  if (!current) return { ok: false, reason: 'There is no decision to change.' }
  if (!isAdmin(f.role) && f.decidedBy !== f.userId) {
    return {
      ok: false,
      reason: 'Only the moderator who took this decision, or an admin, can change it.',
    }
  }
  if (f.state === 'accepted') {
    const a = f.accepted
    if (!a) return { ok: false, reason: 'The preprint for this decision was not found.' }
    if (!a.published) {
      return { ok: false, reason: 'The preprint has been withdrawn since it was accepted.' }
    }
    if (!a.latest) return { ok: false, reason: 'A later version has been accepted since.' }
    if (a.newerOpen) {
      return { ok: false, reason: 'A new version of this preprint has been started since.' }
    }
    if (a.withdrawalOpen) {
      return {
        ok: false,
        reason: 'The authors have asked to withdraw it. Answer that request instead.',
      }
    }
    if (a.doi === 'sending') {
      return {
        ok: false,
        reason: 'Its DOI is being sent to Crossref right now. Try again in a few minutes.',
      }
    }
    if (a.doi === 'sent') {
      return {
        ok: false,
        reason:
          'Its DOI has been sent to Crossref, so the acceptance stands. To take the preprint down, withdraw it.',
      }
    }
  }
  return { ok: true, targets: MODERATOR_DECISIONS.filter((a) => a !== current) }
}

/** The first line of the message the authors get with a changed decision. */
export function replacesLine(decidedAt: string | null): string {
  const when = decidedAt ? parseSqlTime(decidedAt) : null
  const date =
    when && !Number.isNaN(when.getTime())
      ? when.toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: 'UTC',
        })
      : null
  return date ? `This replaces our decision of ${date}.` : 'This replaces our earlier decision.'
}
