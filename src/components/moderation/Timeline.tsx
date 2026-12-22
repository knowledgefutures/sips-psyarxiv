/**
 * The record of a submission, preprint or withdrawal request: decisions with what was checked,
 * flags, moderator discussion, author replies. Private notes are marked so nobody mistakes one
 * for something the authors saw.
 */
import { Check, Lock, MessageSquare, Minus, X } from 'lucide-react'

import { formatDate } from '~/components/ui'
import type { ModerationCheck } from '~/shared/checks'

import { useChecks } from './checks'
import { MessageBlock } from './frame'
import type { TimelineEvent } from './types'

const LABELS: Record<string, string> = {
  submitted: 'Submitted',
  submit: 'Submitted',
  resubmit: 'Resubmitted with changes',
  created: 'Draft started',
  version_started: 'New version started',
  file_uploaded: 'File uploaded',
  upload_started: 'Upload not finished',
  withdrawal_requested: 'Withdrawal requested',
  resubmitted: 'Resubmitted',
  accept: 'Accepted',
  request_revisions: 'Requested revisions',
  reject: 'Rejected',
  decline: 'Declined, not open to resubmission',
  reopened: 'Reopened after an appeal',
  canceled: 'Canceled by the author',
  retracted: 'Taken back by the author to edit',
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
  // Withdrawals with the files removed; `removed` is the earlier separate takedown, now read
  // as one.
  removed: 'Withdrawn, files removed',
  files_removed: 'Removed the files',
  restored: 'Restored',
  purged: 'Purged the content',
  published: 'Published',
  version_published: 'New version published',
  author_reply: 'Author replied',
  publication_doi_changed: 'Changed the journal article DOI',
  // A verified ORCID iD linked after publication (src/worker/published-orcid.ts)
  author_orcid_added: "Added an author's verified ORCID iD",
  // The OSF-era import (tools/single-flow): authors and license as Crossref has them
  authors_as_published: 'Authors set as published',
  // Version DOIs (src/worker/dois/)
  doi_requested: 'Version DOI sent to Doily',
  doi_registered: 'Version DOI registered',
  doi_failed: 'Version DOI refused',
  doi_update_sent: 'Version DOI metadata sent again',
  doi_updated: 'Version DOI metadata updated',
  doi_update_failed: 'Version DOI update refused',
  doi_retry: 'Sent the version DOI again',
  doi_register_again: 'Registered the version DOI again',
  // OSF's review history (tools/osf/build.mjs)
  osf_submit: 'Submitted',
  osf_accept: 'Accepted',
  osf_reject: 'Rejected',
  osf_withdraw: 'Withdrawn',
  osf_edit_comment: 'Edited the decision message',
  // Changed decisions and appeals (shared/decision-change.ts, shared/appeals.ts)
  decision_changed: 'Changed the decision',
  unpublished: 'Taken out of the catalog',
  appeal_requested: 'Appealed the decision',
  appeal_denied: 'Turned down the appeal',
  appeal_granted: 'Granted the appeal',
}

/** What a changed decision went from and to, in words. */
const OUTCOME: Record<string, string> = {
  accept: 'Accepted',
  request_revisions: 'Revisions requested',
  reject: 'Rejected',
  decline: 'Declined',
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
  'appeal_requested',
])

const DOI_STATUS: Record<string, string> = {
  withdrawn: 'marked withdrawn',
  removed: 'marked removed',
}

const CATEGORY: Record<string, string> = {
  person: 'risk to a person',
  public: 'risk to the public',
  legal: 'copyright or legal',
  other: 'other',
}

const FLAG_LABELS: Record<string, string> = {
  tricky: 'tricky',
  language: 'language',
  second_opinion: 'needs a second opinion',
  spam: 'possible spam',
  appeal: 'an appeal',
  training: 'a training case',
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

/** A recorded checklist in the checks' order, with their labels; an unknown key shows as is. */
function labelled(checks: ModerationCheck[], checklist: Record<string, string>) {
  const known = checks.filter((c) => checklist[c.key])
  const rest = Object.keys(checklist)
    .filter((k) => !checks.some((c) => c.key === k))
    .map((key) => ({ key, label: key }))
  return [...known, ...rest]
}

export function Timeline({ events }: { events: TimelineEvent[] }) {
  const checks = useChecks()
  if (!events.length) return <p className="text-muted text-sm">Nothing recorded yet.</p>
  const byId = new Map(events.map((e) => [e.id, e]))
  return (
    <ol className="space-y-4">
      {events.map((e) => {
        const data = dataOf(e)
        // A decision replaced later: struck through, with who changed it and when.
        const replacedBy = e.supersededBy ? byId.get(e.supersededBy) : undefined
        const from = OUTCOME[String(data['from'])]
        const to = OUTCOME[String(data['to'])]
        const checklist = data['checklist'] as Record<string, string> | undefined
        const flag = data['flag'] as string | undefined
        const category = CATEGORY[String(data['removalCategory'])]
        const label =
          (e.kind === 'withdrawn' && data['filesRemoved']
            ? 'Withdrawn, files removed'
            : (LABELS[e.kind] ?? e.kind.replace(/_/g, ' '))) + (category ? ` (${category})` : '')
        const onOsf = data['source'] === 'osf'
        const version = typeof data['version'] === 'number' ? (data['version'] as number) : null
        // A DOI update that marked the version withdrawn or removed at Crossref.
        const marked = DOI_STATUS[String(data['status'])]
        const isDoi = e.kind.startsWith('doi_')
        return (
          <li
            key={e.id}
            className={`relative border-l-2 pl-4 ${onOsf ? 'border-brand-200 border-dashed' : 'border-line'}`}
          >
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              {onOsf ? (
                <span className="badge border-brand-200 bg-brand-50 text-brand-700">From OSF</span>
              ) : null}
              <span className={`text-ink font-medium ${e.supersededBy ? 'line-through' : ''}`}>
                {label}
                {e.kind === 'decision_changed' && from && to ? `: ${from} to ${to}` : ''}
                {flag
                  ? `: ${FLAG_LABELS[flag] ?? flag}${data['value'] ? ` (${String(data['value']).toUpperCase()})` : ''}`
                  : ''}
                {isDoi && marked ? `, ${marked}` : ''}
              </span>
              {version && (onOsf || isDoi) ? (
                <span className="text-muted text-xs">v{version}</span>
              ) : null}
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
              {e.supersededBy ? (
                <span className="badge border-line text-muted">
                  Replaced
                  {replacedBy
                    ? ` by ${replacedBy.actorName ?? 'a moderator'}, ${formatDate(replacedBy.createdAt, true)}`
                    : ''}
                </span>
              ) : null}
            </div>
            {e.kind === 'appeal_requested' && typeof data['reason'] === 'string' ? (
              <MessageBlock
                icon={<MessageSquare className="h-3 w-3" aria-hidden="true" />}
                label="From the author"
              >
                {data['reason']}
              </MessageBlock>
            ) : null}
            {e.publicMessage ? (
              <MessageBlock
                icon={<MessageSquare className="h-3 w-3" aria-hidden="true" />}
                label={FROM_AUTHOR.has(e.kind) ? 'From the author' : 'Sent to the authors'}
              >
                {e.publicMessage}
              </MessageBlock>
            ) : null}
            {e.privateNote ? (
              <MessageBlock
                tone="private"
                icon={<Lock className="h-3 w-3" aria-hidden="true" />}
                label="Moderators only"
              >
                {e.privateNote}
              </MessageBlock>
            ) : null}
            {checklist && Object.keys(checklist).length ? (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {labelled(checks, checklist).map((c) => (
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
                    {checklist[c.key] === 'fail' ? (
                      <X className="h-3 w-3" aria-hidden="true" />
                    ) : checklist[c.key] === 'pass' ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Minus className="h-3 w-3" aria-hidden="true" />
                    )}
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
