/**
 * One withdrawal request: the author's reason (kept permanently, crum W3), the preprint, the
 * exchange so far (W4 — replies stay on the record instead of moving to email), and the decision
 * with a public reason separate from the private message (W2).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Quote } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { Timeline } from '~/components/moderation/Timeline'
import type { TimelineEvent } from '~/components/moderation/types'
import {
  EMPTY_WITHDRAW,
  WithdrawFields,
  type WithdrawDraft,
} from '~/components/moderation/WithdrawForm'
import { ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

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
}

function WithdrawalScreen() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['mod-withdrawal', id],
    queryFn: () => apiGet<Detail>(`/api/moderation/withdrawals/${id}`),
  })
  const [action, setAction] = useState<'approve' | 'decline' | null>(null)
  const [draft, setDraft] = useState<WithdrawDraft>(EMPTY_WITHDRAW)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  if (isLoading) return <Loading />
  if (error || !data)
    return (
      <div className="page py-8">
        <ErrorNote error={error ?? 'Not found'} />
      </div>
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
        ...(action === 'approve' ? { publicReason: draft.publicReason } : {}),
        ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
        ...(draft.templateId ? { templateId: draft.templateId } : {}),
      })
      setDone(
        action === 'approve'
          ? 'Approved. The preprint now shows its tombstone.'
          : 'Declined. The requester has been told.',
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
    try {
      await apiPost(`/api/moderation/withdrawals/${id}/reply`, { message: reply.trim() })
      setReply('')
      void refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page max-w-5xl py-8">
      <Link
        to="/moderation/withdrawals"
        className="text-ink-soft hover:text-ink inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Withdrawal requests
      </Link>
      <h1 className="mt-3 text-2xl">Withdrawal request</h1>
      {fromOsf ? (
        <p className="border-brand-200 bg-brand-50 text-brand-800 mt-2 rounded-md border border-dashed px-4 py-2 text-sm">
          {w.state === 'pending'
            ? 'Pending on OSF: OSF’s moderators decide it there until the move. Read-only here.'
            : `Made and ${w.state} on OSF, imported for the record. Read-only.`}
        </p>
      ) : null}
      {done ? (
        <div
          role="status"
          className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-900"
        >
          {done}
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <section className="card p-5">
            <div className="text-muted text-xs font-semibold tracking-wide uppercase">
              The preprint
            </div>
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
                  Version {p.version} · posted {formatDate(p.firstPostedAt)} · {p.doi}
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
              <p className="text-muted mt-1 text-sm">The preprint could not be found.</p>
            )}
          </section>

          <section className="card p-5">
            <div className="text-muted flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
              <Quote className="h-3.5 w-3.5" aria-hidden="true" /> The author's reason
            </div>
            <blockquote className="text-ink mt-2 text-sm leading-relaxed whitespace-pre-line">
              {w.reason}
            </blockquote>
            <p className="text-muted mt-2 text-xs">
              {w.requesterName ?? 'Unknown'} {w.requesterEmail ? `<${w.requesterEmail}>` : ''} ·{' '}
              {fromOsf ? formatDate(w.createdAt) : timeAgo(w.createdAt)}. Kept on the record
              whatever the decision.
            </p>
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
              Exchange
            </h2>
            <Timeline events={data.events} />
            <div className={fromOsf ? 'hidden' : undefined}>
              <label htmlFor="reply" className="label">
                Write to the requester
              </label>
              <textarea
                id="reply"
                className="input min-h-20 text-sm"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Ask for documentation, explain the policy… The reply stays here."
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm mt-2"
                onClick={sendReply}
                disabled={busy || !reply.trim()}
              >
                Send message
              </button>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          {w.state === 'pending' && !fromOsf ? (
            <section className="card p-4">
              <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
                Decision
              </h2>
              <fieldset className="mt-2 grid grid-cols-2 gap-2">
                <legend className="sr-only">Choose</legend>
                {(['approve', 'decline'] as const).map((a) => (
                  <label key={a} className="cursor-pointer">
                    <input
                      type="radio"
                      name="wd"
                      className="peer sr-only"
                      checked={action === a}
                      onChange={() => {
                        setAction(a)
                        setDraft(EMPTY_WITHDRAW)
                      }}
                    />
                    <span className="border-line peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-focus-visible:ring-brand-300 block rounded-md border px-3 py-2 text-sm font-semibold peer-focus-visible:ring-2">
                      {a === 'approve' ? 'Approve' : 'Decline'}
                      <span className="text-ink-soft mt-0.5 block text-xs font-normal">
                        {a === 'approve'
                          ? 'Withdraw it; leave a tombstone.'
                          : 'The preprint stays public.'}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {action ? (
                <div className="mt-4">
                  <WithdrawFields
                    key={action}
                    kind={action === 'approve' ? 'approve_withdrawal' : 'decline_withdrawal'}
                    draft={draft}
                    setDraft={setDraft}
                    vars={vars}
                    showPublic={action === 'approve'}
                    messageLabel="Message to the requester"
                  />
                </div>
              ) : null}
              {err ? (
                <p role="alert" className="text-accent-700 mt-3 text-sm">
                  {err}
                </p>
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
            </section>
          ) : (
            <section className="card p-4 text-sm">
              <div className="text-ink font-semibold capitalize">{w.state}</div>
              <p className="text-ink-soft mt-1">
                by {w.decidedByName ?? 'a moderator'}{' '}
                {w.decidedAt ? formatDate(w.decidedAt, true) : ''}
              </p>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}

export default function WithdrawalRequest() {
  return (
    <RoleGate need="moderator">
      <WithdrawalScreen />
    </RoleGate>
  )
}
