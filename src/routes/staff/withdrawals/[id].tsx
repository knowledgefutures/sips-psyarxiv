/**
 * One withdrawal request: the author's reason (kept permanently, crum W3), the preprint, the
 * exchange so far (W4 — replies stay on the record instead of moving to email), and the decision
 * with a public reason separate from the private message (W2).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Quote } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { Badge, Breadcrumb, ChoiceCard, Panel } from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import {
  RemoveFilesField,
  WITHDRAW_WILL,
  WITHDRAW_WONT,
  type RemovalChoice,
} from '~/components/moderation/TakedownPanel'
import { Timeline } from '~/components/moderation/Timeline'
import type { TimelineEvent } from '~/components/moderation/types'
import {
  EMPTY_WITHDRAW,
  WithdrawFields,
  type WithdrawDraft,
} from '~/components/moderation/WithdrawForm'
import { ErrorNote, formatDate, Loading, Notice, Page, PageHeader, timeAgo } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'

interface Detail {
  request: {
    id: string
    preprintId: string
    reason: string
    state: 'pending' | 'approved' | 'declined'
    createdAt: string
    decidedAt: string | null
    decidedByName: string | null
    requesterName: string | null
    requesterEmail: string | null
    source: 'native' | 'osf'
  }
  preprint: {
    id: string
    title: string
    state: string
    version: number
    doi: string | null
    firstPostedAt: string | null
    authors: { id: string; name: string }[]
    fileUrl: string | null
    withdrawalReason: string | null
  } | null
  events: TimelineEvent[]
  /** The preprint's other withdrawal requests, newest first, with their exchanges. */
  others: {
    id: string
    reason: string
    state: 'pending' | 'approved' | 'declined'
    source: 'native' | 'osf'
    createdAt: string
    decidedAt: string | null
    requesterName: string | null
    events: TimelineEvent[]
  }[]
}

const REQUEST_STATE: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  declined: 'Declined',
}

/** Other requests to withdraw the same preprint, so a repeat is read with its history. */
function OtherRequests({ others }: { others: Detail['others'] }) {
  if (!others.length) return null
  return (
    <Panel id="wd-others" title={`Other requests for this preprint (${others.length})`}>
      <ul className="space-y-3">
        {others.map((o, i) => (
          <li key={o.id}>
            <details open={i === 0} className="border-line rounded-md border p-3">
              <summary className="cursor-pointer text-sm">
                <span className="text-ink font-medium">{REQUEST_STATE[o.state] ?? o.state}</span>{' '}
                <span className="text-muted">
                  · {o.requesterName ?? 'Unknown'} · {formatDate(o.createdAt)}
                  {o.source === 'osf' ? ' · on OSF' : ''}
                </span>
              </summary>
              <blockquote className="text-ink mt-2 text-sm leading-relaxed whitespace-pre-line">
                {o.reason}
              </blockquote>
              {o.events.length ? (
                <div className="mt-3">
                  <Timeline events={o.events} />
                </div>
              ) : null}
              <Link to={`/staff/withdrawals/${o.id}`} className="link mt-2 inline-block text-xs">
                Open this request
              </Link>
            </details>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function WithdrawalScreen() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['mod-withdrawal', id],
    queryFn: () => apiGet<Detail>(`/api/moderation/withdrawals/${id}`),
  })
  const { data: ctx } = useAppContext()
  // Approving withdraws the preprint, which only admins may do (#148); moderators can decline.
  const canApprove = !!ctx?.capabilities.isAdmin
  const [action, setAction] = useState<'approve' | 'decline' | null>(null)
  const [draft, setDraft] = useState<WithdrawDraft>(EMPTY_WITHDRAW)
  const [removeFiles, setRemoveFiles] = useState<RemovalChoice | null>(null)
  const [reply, setReply] = useState('')
  const [replyErr, setReplyErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  if (isLoading)
    return (
      <Page>
        <Loading label="Loading the request" rows={3} />
      </Page>
    )
  if (error || !data)
    return (
      <Page>
        <ErrorNote error={error ?? 'Not found'} />
      </Page>
    )
  const { request: w, preprint: p } = data
  const fromOsf = w.source === 'osf'
  const vars = {
    title: p?.title ?? '',
    authorName: w.requesterName ?? 'author',
    url: `${window.location.origin}/preprint/${w.preprintId}`,
  }

  const decide = async () => {
    if (!action) return
    setBusy(true)
    setErr(null)
    try {
      await apiPost(`/api/moderation/withdrawals/${id}/decision`, {
        action,
        message: draft.message,
        ...(action === 'approve' ? { publicReason: draft.publicReason, removeFiles } : {}),
        ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
        ...(draft.templateId ? { templateId: draft.templateId } : {}),
      })
      setDone(
        action === 'approve'
          ? `Approved. The preprint is withdrawn: its page shows the banner and the reason${removeFiles ? ', without its files' : ''}.`
          : 'Declined. The requester has been notified.',
      )
      void qc.invalidateQueries({ queryKey: ['mod-withdrawals'] })
      void qc.invalidateQueries({ queryKey: ['mod-summary'] })
      void refetch()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const sendReply = async () => {
    if (!reply.trim()) return
    setBusy(true)
    setReplyErr(null)
    try {
      await apiPost(`/api/moderation/withdrawals/${id}/reply`, { message: reply.trim() })
      setReply('')
      void refetch()
    } catch (e) {
      setReplyErr(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page>
      <Breadcrumb
        to={fromOsf ? '/staff/withdrawals?source=osf' : '/staff/withdrawals'}
        label="Withdrawal requests"
      >
        {w.preprintId}
      </Breadcrumb>
      <PageHeader title="Withdrawal request" />
      {fromOsf ? (
        <Notice
          tone="info"
          className="mb-4"
          title={w.state === 'pending' ? 'Pending on OSF' : 'On OSF'}
        >
          {w.state === 'pending'
            ? 'OSF’s moderators decide this request on OSF until the migration. Read-only here.'
            : `Made and ${w.state} on OSF, imported for the record. Read-only.`}
        </Notice>
      ) : null}
      {done ? (
        <Notice tone="success" className="mb-4">
          {done}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Panel id="wd-preprint" title="The preprint">
            {p ? (
              <>
                <Link
                  to={`/preprint/${p.id}`}
                  className="text-ink hover:text-brand-700 mt-1 block font-serif text-xl"
                >
                  {p.title}
                </Link>
                <p className="text-ink-soft mt-1 text-sm">
                  {p.authors.map((a) => a.name).join(', ')}
                </p>
                <p className="text-muted mt-1 text-xs">
                  Version {p.version} · posted {formatDate(p.firstPostedAt)}
                  {p.doi ? (
                    <>
                      {' · '}
                      <a
                        href={doiUrl(p.doi)}
                        target="_blank"
                        rel="noreferrer"
                        className="link break-all"
                      >
                        {doiUrl(p.doi)}
                      </a>
                    </>
                  ) : null}
                  {p.state === 'withdrawn' ? ` · withdrawn: ${p.withdrawalReason ?? ''}` : ''}
                </p>
                {p.fileUrl ? (
                  <a
                    className="link mt-2 inline-block text-sm"
                    href={p.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read the manuscript
                  </a>
                ) : null}
              </>
            ) : (
              <p className="text-muted text-sm">The preprint could not be found.</p>
            )}
          </Panel>

          <Panel
            id="wd-reason"
            title={
              <span className="inline-flex items-center gap-2">
                <Quote className="h-3.5 w-3.5" aria-hidden="true" /> The author's reason
              </span>
            }
          >
            <blockquote className="text-ink text-sm leading-relaxed whitespace-pre-line">
              {w.reason}
            </blockquote>
            <p className="text-muted mt-2 text-xs">
              {w.requesterName ?? 'Unknown'} {w.requesterEmail ? `<${w.requesterEmail}>` : ''} ·{' '}
              {fromOsf ? formatDate(w.createdAt) : timeAgo(w.createdAt)}. Retained on the record
              regardless of the decision.
            </p>
          </Panel>

          <OtherRequests others={data.others ?? []} />

          <Panel id="wd-exchange" title="Exchange">
            <Timeline events={data.events} />
            <div className={fromOsf ? 'hidden' : undefined}>
              <label htmlFor="reply" className="label">
                Write to the requester
              </label>
              <textarea
                id="reply"
                className="input mt-0 min-h-20 text-sm"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Request documentation or explain the policy. The reply is kept with the request."
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm mt-2"
                onClick={sendReply}
                disabled={busy || !reply.trim()}
              >
                Send message
              </button>
              {replyErr ? (
                <div className="mt-2">
                  <ErrorNote error={replyErr} />
                </div>
              ) : null}
            </div>
          </Panel>
        </div>

        <aside className="space-y-4">
          {w.state === 'pending' && !fromOsf ? (
            <Panel id="wd-decide" title="Decision">
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="sr-only">Choose</legend>
                {(canApprove ? (['approve', 'decline'] as const) : (['decline'] as const)).map(
                  (a) => (
                    <ChoiceCard
                      key={a}
                      name="wd"
                      checked={action === a}
                      onChange={() => {
                        setAction(a)
                        setDraft(EMPTY_WITHDRAW)
                      }}
                      label={a === 'approve' ? 'Approve' : 'Decline'}
                      hint={
                        a === 'approve'
                          ? 'The preprint is withdrawn. Its page stays, with a banner and the reason.'
                          : 'The preprint stays public.'
                      }
                    />
                  ),
                )}
              </fieldset>
              {!canApprove ? (
                <p className="text-muted mt-2 text-xs">
                  Only admins can approve a withdrawal. To support it, add a note below for them.
                </p>
              ) : null}
              {action === 'approve' ? (
                <ul className="text-ink-soft mt-3 list-disc space-y-0.5 pl-4 text-xs">
                  {[...WITHDRAW_WILL, ...WITHDRAW_WONT].map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              ) : null}
              {action ? (
                <div className="mt-4">
                  <WithdrawFields
                    key={action}
                    kind={action === 'approve' ? 'approve_withdrawal' : 'decline_withdrawal'}
                    draft={draft}
                    setDraft={setDraft}
                    vars={vars}
                    showPublic={action === 'approve'}
                    messageLabel="Message to the authors"
                  />
                  {action === 'approve' ? (
                    <RemoveFilesField value={removeFiles} onChange={setRemoveFiles} idPrefix="wr" />
                  ) : null}
                </div>
              ) : null}
              {err ? (
                <Notice tone="error" className="mt-3">
                  {err}
                </Notice>
              ) : null}
              <button
                type="button"
                className="btn btn-primary mt-4 w-full"
                disabled={
                  !action ||
                  busy ||
                  !draft.message.trim() ||
                  (action === 'approve' && !draft.publicReason.trim())
                }
                onClick={decide}
              >
                {busy
                  ? 'Sending…'
                  : action === 'approve'
                    ? 'Approve withdrawal'
                    : action === 'decline'
                      ? 'Decline request'
                      : 'Choose a decision'}
              </button>
            </Panel>
          ) : (
            <Panel id="wd-decided" title="Decision" className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    w.state === 'approved'
                      ? 'success'
                      : w.state === 'declined'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {w.state === 'approved'
                    ? 'Approved'
                    : w.state === 'declined'
                      ? 'Declined'
                      : 'Pending'}
                </Badge>
                {fromOsf ? <Badge tone="brand">On OSF</Badge> : null}
              </div>
              {w.decidedAt ? (
                <p className="text-ink-soft mt-2">
                  by {w.decidedByName ?? 'a moderator'}, {formatDate(w.decidedAt, true)}
                </p>
              ) : null}
            </Panel>
          )}
        </aside>
      </div>
    </Page>
  )
}

export default function WithdrawalRequest() {
  return (
    <RoleGate need="moderator">
      <WithdrawalScreen />
    </RoleGate>
  )
}
