/**
 * The record of a submission, preprint or withdrawal request: decisions with what was checked,
 * flags, moderator discussion, author replies. Private notes are marked so nobody mistakes one
 * for something the authors saw.
 */
import { Lock, MessageSquare } from 'lucide-react'

import { formatDate } from '~/components/ui'
import { CHECKLIST } from '~/shared/workflow'

import type { TimelineEvent } from './types'

const LABELS: Record<string, string> = {
  submitted: 'Submitted',
  submit: 'Submitted',
  resubmit: 'Resubmitted with changes',
  created: 'Draft started',
  version_started: 'New version started',
  file_uploaded: 'File uploaded',
  withdrawal_requested: 'Withdrawal requested',
  resubmitted: 'Resubmitted',
  accept: 'Accepted',
  request_revisions: 'Requested revisions',
  reject: 'Rejected',
  decline: 'Declined — no resubmission',
  canceled: 'Canceled by the author',
  cancel: 'Canceled by the author',
  flagged: 'Flagged',
  unflagged: 'Resolved a flag',
  comment: 'Moderator note',
  reply: 'Message to the author',
  moderator_reply: 'Message to the author',
  approved: 'Approved the withdrawal',
  declined: 'Declined the withdrawal',
  requested: 'Requested withdrawal',
  withdrawn: 'Withdrawn',
  published: 'Published',
  version_published: 'New version published',
  author_reply: 'Author replied',
  // OSF's review history (tools/osf/build.mjs)
  osf_submit: 'Submitted',
  osf_accept: 'Accepted',
  osf_reject: 'Rejected',
  osf_withdraw: 'Withdrawn',
  osf_edit_comment: 'Edited the decision message',
}

/** Events the author wrote; their message came from them, not to them. */
const FROM_AUTHOR = new Set([
  'requested',
  'withdrawal_requested',
  'author_reply',
  'submitted',
  'resubmitted',
  'submit',
  'resubmit',
  'osf_submit',
])

const FLAG_LABELS: Record<string, string> = {
  tricky: 'tricky',
  language: 'language',
  second_opinion: 'needs a second opinion',
  spam: 'possible spam',
}

function dataOf(e: TimelineEvent): Record<string, unknown> {
  if (!e.data) return {}
  if (typeof e.data === 'string') {
    try {
      return JSON.parse(e.data) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  return e.data
}

export function Timeline({ events }: { events: TimelineEvent[] }) {
  if (!events.length) return <p className="text-muted text-sm">Nothing recorded yet.</p>
  return (
    <ol className="space-y-4">
      {events.map((e) => {
        const data = dataOf(e)
        const checklist = data['checklist'] as Record<string, string> | undefined
        const flag = data['flag'] as string | undefined
        const label = LABELS[e.kind] ?? e.kind.replace(/_/g, ' ')
        const onOsf = data['source'] === 'osf'
        const version = typeof data['version'] === 'number' ? (data['version'] as number) : null
        return (
          <li
            key={e.id}
            className={`relative border-l-2 pl-4 ${onOsf ? 'border-brand-200 border-dashed' : 'border-line'}`}
          >
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              {onOsf ? (
                <span className="badge border-brand-200 bg-brand-50 text-brand-700">On OSF</span>
              ) : null}
              <span className="text-ink font-medium">
                {label}
                {flag
                  ? ` — ${FLAG_LABELS[flag] ?? flag}${data['value'] ? ` (${String(data['value']).toUpperCase()})` : ''}`
                  : ''}
              </span>
              {version && onOsf ? <span className="text-muted text-xs">v{version}</span> : null}
              <span className="text-ink-soft">
                {e.actorName ??
                  (onOsf
                    ? FROM_AUTHOR.has(e.kind)
                      ? 'The submitter'
                      : 'OSF moderator'
                    : 'System')}
              </span>
              <span className="text-muted text-xs">{formatDate(e.createdAt, true)}</span>
              {data['bulk'] ? (
                <span className="badge border-line text-muted">bulk action</span>
              ) : null}
            </div>
            {e.publicMessage ? (
              <div className="border-line bg-paper text-ink-soft mt-1.5 rounded-md border px-3 py-2 text-sm whitespace-pre-wrap">
                <div className="text-muted mb-1 flex items-center gap-1 text-xs font-medium">
                  <MessageSquare className="h-3 w-3" aria-hidden="true" />{' '}
                  {FROM_AUTHOR.has(e.kind) ? 'From the author' : 'Sent to the authors'}
                </div>
                {e.publicMessage}
              </div>
            ) : null}
            {e.privateNote ? (
              <div className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm whitespace-pre-wrap text-amber-950">
                <div className="mb-1 flex items-center gap-1 text-xs font-medium text-amber-800">
                  <Lock className="h-3 w-3" aria-hidden="true" /> Moderators only
                </div>
                {e.privateNote}
              </div>
            ) : null}
            {checklist && Object.keys(checklist).length ? (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {CHECKLIST.filter((c) => checklist[c.key]).map((c) => (
                  <li
                    key={c.key}
                    className={`badge ${
                      checklist[c.key] === 'fail'
                        ? 'border-accent-400 bg-accent-50 text-accent-700'
                        : checklist[c.key] === 'pass'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-line text-muted'
                    }`}
                  >
                    {checklist[c.key] === 'fail' ? '✗' : checklist[c.key] === 'pass' ? '✓' : '–'}{' '}
                    {c.label}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
