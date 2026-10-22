/**
 * The submission and version state machine (crum V7): every state, every action, and who may
 * take it. The Worker enforces it, the SPA draws its buttons from it, and /about/workflow
 * renders it, so the three can't disagree.
 *
 * Decisions this encodes, from the team's recordings:
 *
 *  - **Two ways to say no** (M4). `reject` means "not like this, you may submit again";
 *    `decline` means "do not send this back", and closes the work to new submissions from
 *    the same preprint.
 *  - **Revisions go back to the author** in the same submission, not as a new one, so the
 *    moderator's checklist and the thread stay with it (M5).
 *  - **An author's own exit before acceptance is a cancellation, not a withdrawal** (W5). Only
 *    a published preprint can be withdrawn, so withdrawal counts mean retractions.
 *  - **Versions come only from the published preprint** (V2, V3). A new version is a new
 *    submission against an accepted preprint, numbered current + 1 when submitted, one at a
 *    time. A rejected or declined submission has nothing to version on top of.
 *  - **No action is preselected** (M3). The SPA renders decisions as equal choices; accepting
 *    requires choosing it.
 */
import type { SubmissionState, TemplateKind } from '~/db/schema'

export type { SubmissionState }

export type Actor = 'author' | 'moderator'

export interface StateInfo {
  label: string
  /** For the author. */
  description: string
  /** Terminal states take no further action. */
  terminal: boolean
}

export const STATES: Record<SubmissionState, StateInfo> = {
  draft: {
    label: 'Draft',
    description: 'Not yet submitted. Only you can see it.',
    terminal: false,
  },
  pending: {
    label: 'Awaiting moderation',
    description: 'With the moderators. Most submissions are decided within 24–72 hours.',
    terminal: false,
  },
  revisions_requested: {
    label: 'Revisions requested',
    description: 'A moderator asked for changes. Edit and resubmit; it returns to the queue.',
    terminal: false,
  },
  accepted: {
    label: 'Accepted',
    description: 'Public on PsyArXiv, with its own DOI.',
    terminal: true,
  },
  rejected: {
    label: 'Rejected',
    description: 'Not accepted in this form. You may submit a new, corrected version.',
    terminal: true,
  },
  declined: {
    label: 'Declined',
    description: 'Not accepted, and not open to resubmission.',
    terminal: true,
  },
  canceled: {
    label: 'Canceled',
    description: 'Withdrawn by you before a decision. It does not count as a withdrawal.',
    terminal: true,
  },
}

export type SubmissionAction =
  | 'submit'
  | 'edit'
  | 'resubmit'
  | 'cancel'
  | 'accept'
  | 'request_revisions'
  | 'reject'
  | 'decline'

export interface ActionInfo {
  label: string
  actor: Actor
  from: SubmissionState[]
  to: SubmissionState | null
  /** The canned messages this decision offers (M13). */
  template?: TemplateKind
  /** One line for the moderator, shown under the button. */
  hint: string
}

export const ACTIONS: Record<SubmissionAction, ActionInfo> = {
  submit: {
    label: 'Submit for moderation',
    actor: 'author',
    from: ['draft'],
    to: 'pending',
    hint: 'Sends it to the moderators.',
  },
  edit: {
    label: 'Edit',
    actor: 'author',
    from: ['draft', 'revisions_requested'],
    to: null,
    hint: 'Change the metadata or replace the file.',
  },
  resubmit: {
    label: 'Resubmit',
    actor: 'author',
    from: ['revisions_requested'],
    to: 'pending',
    hint: 'Returns it to the queue with your changes.',
  },
  cancel: {
    label: 'Cancel submission',
    actor: 'author',
    from: ['draft', 'pending', 'revisions_requested'],
    to: 'canceled',
    hint: 'Takes it out of moderation. It was never public, so this is not a withdrawal.',
  },
  accept: {
    label: 'Accept',
    actor: 'moderator',
    from: ['pending'],
    to: 'accepted',
    template: 'accept',
    hint: 'Publishes it and assigns its DOI.',
  },
  request_revisions: {
    label: 'Request revisions',
    actor: 'moderator',
    from: ['pending'],
    to: 'revisions_requested',
    template: 'revise',
    hint: 'Back to the author to fix and resubmit.',
  },
  reject: {
    label: 'Reject',
    actor: 'moderator',
    from: ['pending'],
    to: 'rejected',
    template: 'reject',
    hint: 'Not in this form. The author may submit again.',
  },
  decline: {
    label: 'Decline, no resubmission',
    actor: 'moderator',
    from: ['pending'],
    to: 'declined',
    template: 'decline',
    hint: 'Final. The author cannot resubmit this work.',
  },
}

export const MODERATOR_DECISIONS: SubmissionAction[] = [
  'accept',
  'request_revisions',
  'reject',
  'decline',
]

export function canTake(action: SubmissionAction, state: SubmissionState): boolean {
  return ACTIONS[action].from.includes(state)
}

/** Author-side actions available from a state, in display order. */
export function authorActions(state: SubmissionState): SubmissionAction[] {
  return (['submit', 'resubmit', 'edit', 'cancel'] as const).filter((a) => canTake(a, state))
}

/**
 * What a moderator verified, recorded with each decision (M5). `fail` items are what the next
 * moderator checks first on resubmission.
 */
export const CHECKLIST = [
  { key: 'title', label: 'Title matches the manuscript' },
  { key: 'authors', label: 'Author list and order match the manuscript' },
  { key: 'contact', label: 'Manuscript has a contact email' },
  { key: 'scope', label: 'In scope for psychological science' },
  { key: 'file', label: 'File is the complete manuscript' },
  { key: 'language', label: 'The stated language matches the manuscript' },
] as const
export type ChecklistKey = (typeof CHECKLIST)[number]['key']
export type ChecklistValue = 'pass' | 'fail' | 'na'

/** Preprint-level (post-publication) actions. */
export const PREPRINT_ACTIONS = {
  new_version: {
    label: 'Submit a new version',
    actor: 'author',
    hint: 'Moderated like a new submission. The current version stays public until it is accepted.',
  },
  request_withdrawal: {
    label: 'Request withdrawal',
    actor: 'author',
    hint: 'A moderator reviews the request. The preprint leaves a public tombstone.',
  },
  withdraw: {
    label: 'Withdraw',
    actor: 'moderator',
    hint: 'Replaces the preprint with a tombstone. Moderators can still read it.',
  },
} as const
