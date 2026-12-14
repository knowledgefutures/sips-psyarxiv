/**
 * The submission and version state machine: every state, every action, and who may
 * take it. The Worker enforces it, the SPA draws its buttons from it, and /about/workflow
 * renders it, so the three can't disagree.
 *
 * Decisions this encodes:
 *
 *  - **Two ways to say no**. `reject` means "not like this, you may submit again";
 *    `decline` means "do not send this back", and closes the work to new submissions from
 *    the same preprint.
 *  - **Revisions go back to the author** in the same submission, not as a new one, so the
 *    moderator's checklist and the thread stay with it.
 *  - **An author's own exit before acceptance is a cancellation, not a withdrawal**. Only
 *    a published preprint can be withdrawn, so withdrawal counts mean retractions.
 *  - **Versions come only from the published preprint**. A new version is a new
 *    submission against an accepted preprint, numbered current + 1 when submitted, one at a
 *    time. A rejected or declined submission has nothing to version on top of.
 *  - **No action is preselected**. The SPA renders decisions as equal choices; accepting
 *    requires choosing it.
 */
import type { SubmissionState, TemplateKind } from '~/db/schema'

export type { SubmissionState }

export type Actor = 'author' | 'moderator' | 'admin'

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
    description: 'Not accepted to the service. Decision open to appeal.',
    terminal: true,
  },
  declined: {
    label: 'Declined',
    description: 'Not accepted to the service. Not eligible for appeal.',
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
  | 'retract'
  | 'accept'
  | 'request_revisions'
  | 'reject'
  | 'decline'
  | 'reopen'

export interface ActionInfo {
  label: string
  actor: Actor
  from: SubmissionState[]
  to: SubmissionState | null
  /** The canned messages this decision offers. */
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
  // Changing a submission the moderators have not decided means taking it back first, so it never
  // changes under a moderator reviewing it.
  retract: {
    label: 'Take back to edit',
    actor: 'author',
    from: ['pending'],
    to: 'draft',
    hint: 'Takes it out of the moderation queue so you can change it. Submit it again when it is ready.',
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
    hint: 'Not accepted to the service. Decision open to appeal.',
  },
  decline: {
    label: 'Decline, no resubmission',
    actor: 'moderator',
    from: ['pending'],
    to: 'declined',
    template: 'decline',
    hint: 'Not accepted and not eligible for appeal; verify before selecting.',
  },
  reopen: {
    label: 'Reopen after appeal',
    actor: 'admin',
    from: ['rejected', 'declined'],
    to: 'pending',
    hint: 'After a successful appeal: back to the queue, flagged as an appeal, for a new decision.',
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

/**
 * A draft that was submitted and then taken back to edit. Only a take-back leaves a draft with
 * a submitted date (copies for a new version or an appeal start without one), and the author
 * needs to know the moderators no longer have it.
 */
export function wasTakenBack(sub: { state: SubmissionState; submittedAt: string | null }): boolean {
  return sub.state === 'draft' && !!sub.submittedAt
}

export const TAKEN_BACK = {
  label: 'Taken back from moderation',
  description:
    'You took this out of the moderation queue, so the moderators do not have it. Submit it again when it is ready.',
}

/** Author-side actions available from a state, in display order. */
export function authorActions(state: SubmissionState): SubmissionAction[] {
  return (['submit', 'resubmit', 'edit', 'retract', 'cancel'] as const).filter((a) =>
    canTake(a, state),
  )
}

/**
 * What a moderator verified is recorded with each decision, by check key; `fail` items
 * are what the next moderator checks first on resubmission. The checks themselves are rows of
 * `moderation_checks`, kept by admins (src/shared/checks.ts).
 */
export type { ChecklistValue } from './checks'

/** Preprint-level (post-publication) actions. */
export const PREPRINT_ACTIONS = {
  new_version: {
    label: 'Update preprint',
    actor: 'author',
    hint: 'Any change to the paper (its file, title, authors, license, links, or other details) is a new version, moderated like a new submission. The current version stays public until it is accepted. Keywords and the journal article DOI change in place.',
  },
  request_withdrawal: {
    label: 'Request withdrawal',
    actor: 'author',
    hint: 'An admin reviews the request. If approved, the page stays with a banner saying it was withdrawn and why.',
  },
  withdraw: {
    label: 'Withdraw',
    actor: 'admin',
    hint: 'The page stays, with a banner and the public reason; the title reads "Withdrawn: …" in its metadata and DOI record. The files stay unless the admin also removes them.',
  },
  remove_files: {
    label: 'Remove the files',
    actor: 'admin',
    hint: 'For a risk to a person or the public, or a copyright or legal matter. The withdrawn page stays without its download or reader; admins later purge the files.',
  },
  restore: {
    label: 'Restore',
    actor: 'admin',
    hint: 'Undoes a withdrawal made here, with a note: posted again, its files back unless purged.',
  },
} as const
