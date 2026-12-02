/** The author-visible history of a submission or withdrawal request. */
import type { TimelineEntry } from '~/shared/submission'

import { formatDate } from '../ui'

const LABELS: Record<string, string> = {
  created: 'Draft started',
  version_started: 'New version started',
  file_uploaded: 'Manuscript uploaded',
  submitted: 'Submitted for moderation',
  resubmitted: 'Resubmitted with revisions',
  canceled: 'Canceled',
  retracted: 'Taken back to edit',
  accept: 'Accepted and posted',
  accepted: 'Accepted and posted',
  revisions_requested: 'Revisions requested',
  rejected: 'Rejected',
  request_revisions: 'Revisions requested',
  reject: 'Rejected',
  decline: 'Declined',
  reopened: 'Reopened after your appeal',
  requested: 'Withdrawal requested',
  author_reply: 'Reply',
  declined: 'Declined',
  moderator_reply: 'Reply from the moderators',
  appeal_requested: 'You appealed the decision',
  appeal_denied: 'Appeal turned down',
  appeal_granted: 'Appeal granted',
}

/** The same words mean something else on a withdrawal request. */
const WITHDRAWAL_LABELS: Record<string, string> = {
  approved: 'Withdrawal approved',
  approve: 'Withdrawal approved',
  declined: 'Request declined',
  decline: 'Request declined',
}

export function Timeline({
  entries,
  of = 'submission',
}: {
  entries: TimelineEntry[]
  of?: 'submission' | 'withdrawal'
}) {
  const label = (kind: string) =>
    (of === 'withdrawal' ? WITHDRAWAL_LABELS[kind] : undefined) ??
    LABELS[kind] ??
    kind.replace(/_/g, ' ')
  if (!entries.length) return <p className="text-muted text-sm">No activity recorded.</p>
  return (
    <ol className="border-line relative space-y-5 border-l pl-5">
      {entries.map((e, i) => (
        <li key={i} className="relative">
          <span
            aria-hidden="true"
            className={`border-surface absolute top-1.5 -left-[1.6rem] h-2.5 w-2.5 rounded-full border-2 ${
              e.actor === 'a moderator' ? 'bg-accent-500' : 'bg-brand-500'
            }`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className={`text-ink font-medium ${e.replaced ? 'line-through' : ''}`}>
              {label(e.kind)}
            </span>
            {e.replaced ? (
              <span className="badge border-line text-muted">Replaced by a later decision</span>
            ) : null}
            <span className="text-muted text-xs">
              {e.actor === 'you' ? 'You' : e.actor === 'a moderator' ? 'A moderator' : ''}
              {e.actor ? ' · ' : ''}
              {formatDate(e.at, true)}
            </span>
          </div>
          {e.message ? (
            <p
              className={`mt-1.5 rounded-[var(--radius-card)] border px-3 py-2 text-sm whitespace-pre-line ${
                e.actor === 'a moderator'
                  ? 'border-accent-100 bg-accent-50 text-ink'
                  : 'border-line bg-paper text-ink-soft'
              }`}
            >
              {e.message}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  )
}
