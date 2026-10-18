/**
 * A published preprint, as moderators see it: its history (submissions, versions, requests)
 * and the withdraw action (crum W1). Moderators can still read a withdrawn preprint (W6).
 */
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { OsfHistoryCard } from '~/components/moderation/OsfHistoryCard'
import { Timeline } from '~/components/moderation/Timeline'
import type { OsfHistory, TimelineEvent } from '~/components/moderation/types'
import {
  EMPTY_WITHDRAW,
  WithdrawFields,
  type WithdrawDraft,
} from '~/components/moderation/WithdrawForm'
import { ErrorNote, formatDate, Loading, StateBadge } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import type { SubmissionState } from '~/shared/workflow'

interface Detail {
  preprint: {
    id: string
    title: string
    state: 'published' | 'withdrawn'
    version: number
    doi: string | null
    firstPostedAt: string | null
    withdrawnAt: string | null
    withdrawalReason: string | null
    authors: { id: string; name: string }[]
    source: 'osf' | 'native'
    osfUrl: string | null
    versions: {
      version: number
      doi: string | null
      postedAt: string | null
      state: string
      fileUrl: string | null
      withdrawalReason: string | null
      fileRevisions: number | null
    }[]
    supplements: { url: string; status: string | null } | null
  }
  events: TimelineEvent[]
  withdrawalRequests: {
    id: string
    state: string
    reason: string
    source: 'native' | 'osf'
    createdAt: string
    decidedAt: string | null
    requesterName: string | null
    declineMessage: string | null
  }[]
  submissions: {
    id: string
    state: string
    source: 'native' | 'osf'
    version: number | null
    title: string
    submittedAt: string | null
    decidedAt: string | null
    decisionMessage: string | null
  }[]
  osfSubmitter: OsfHistory | null
}

function PreprintModeration() {
  const { id = '' } = useParams()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['mod-preprint', id],
    queryFn: () => apiGet<Detail>(`/api/moderation/preprints/${id}`),
  })
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<WithdrawDraft>(EMPTY_WITHDRAW)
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
  const p = data.preprint

  const withdraw = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiPost<{ notified: number }>(`/api/moderation/preprints/${id}/withdraw`, {
        publicReason: draft.publicReason,
        ...(draft.message.trim() ? { message: draft.message.trim() } : {}),
        ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
        ...(draft.templateId ? { templateId: draft.templateId } : {}),
      })
      setDone(
        `Withdrawn. ${res.notified ? `${res.notified} author${res.notified === 1 ? '' : 's'} notified.` : 'No author emails on record (imported from OSF).'}`,
      )
      setOpen(false)
      void refetch()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page max-w-5xl py-8">
      <Link
        to="/moderation"
        className="text-ink-soft hover:text-ink inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Moderation
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-muted text-xs font-semibold tracking-wide uppercase">
            Preprint {p.id} · {p.source === 'osf' ? 'imported from OSF' : 'submitted here'}
          </div>
          <h1 className="mt-1 text-2xl">{p.title}</h1>
          <p className="text-ink-soft mt-1 text-sm">{p.authors.map((a) => a.name).join(', ')}</p>
        </div>
        <Link to={`/preprint/${p.id}`} className="btn btn-secondary btn-sm">
          Public page
        </Link>
      </div>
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
            <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
              Versions
            </h2>
            <ul className="divide-line mt-2 divide-y text-sm">
              {p.versions.map((v) => (
                <li
                  key={v.version}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    <strong>v{v.version}</strong> · {formatDate(v.postedAt)} ·{' '}
                    <span className="font-mono text-xs">{v.doi}</span>
                    {v.state === 'withdrawn' ? (
                      <span className="badge border-accent-400 text-accent-700 ml-2">
                        withdrawn
                      </span>
                    ) : null}
                    {v.fileRevisions && v.fileRevisions > 1 ? (
                      <span className="badge border-line text-muted ml-2">
                        {v.fileRevisions} file revisions on OSF
                      </span>
                    ) : null}
                    {v.state === 'withdrawn' && v.withdrawalReason ? (
                      <span className="text-muted block text-xs">“{v.withdrawalReason}”</span>
                    ) : null}
                  </span>
                  {v.fileUrl ? (
                    <a className="link text-xs" href={v.fileUrl} target="_blank" rel="noreferrer">
                      {v.state === 'withdrawn' ? 'Read (moderators only)' : 'File'}
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
          {data.submissions.length ? (
            <section className="card p-5">
              <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
                Submissions that weren't published
              </h2>
              <ul className="divide-line mt-2 divide-y text-sm">
                {data.submissions.map((s) => (
                  <li key={s.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        className="link"
                        to={
                          s.source === 'osf' ? `/moderation/history/${s.id}` : `/moderation/${s.id}`
                        }
                      >
                        {s.version ? `Version ${s.version}` : 'Submission'} ·{' '}
                        {formatDate(s.submittedAt)}
                      </Link>
                      <span className="flex gap-1.5">
                        {s.source === 'osf' ? (
                          <span className="badge border-brand-200 bg-brand-50 text-brand-700">
                            On OSF
                          </span>
                        ) : null}
                        <StateBadge state={s.state as SubmissionState} />
                      </span>
                    </div>
                    {s.decisionMessage ? (
                      <p className="text-ink-soft mt-0.5 line-clamp-2 text-xs">
                        “{s.decisionMessage}”
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.withdrawalRequests.length ? (
            <section className="card p-5">
              <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
                Withdrawal requests
              </h2>
              <ul className="divide-line mt-2 divide-y text-sm">
                {data.withdrawalRequests.map((w) => (
                  <li key={w.id} className="py-2">
                    <Link className="link" to={`/moderation/withdrawals/${w.id}`}>
                      {w.requesterName ?? 'Author'}, {formatDate(w.createdAt)} — {w.state}
                    </Link>
                    {w.source === 'osf' ? (
                      <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-2">
                        On OSF
                      </span>
                    ) : null}
                    <p className="text-ink-soft mt-0.5 line-clamp-2">
                      <span className="text-muted">Author’s reason: </span>“{w.reason}”
                    </p>
                    {w.declineMessage ? (
                      <p className="text-ink-soft mt-0.5 line-clamp-2">
                        <span className="text-muted">Moderator: </span>“{w.declineMessage}”
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="card p-5">
            <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
              Record
            </h2>
            {p.source === 'osf' ? (
              <p className="text-muted mt-1 text-xs">
                Entries marked “On OSF” are OSF’s moderation history for this preprint: who
                submitted each version, who decided it, and what they wrote.
              </p>
            ) : null}
            <div className="mt-3">
              <Timeline events={data.events} />
            </div>
          </section>
        </div>
        <aside className="space-y-4">
          {data.osfSubmitter ? (
            <OsfHistoryCard h={data.osfSubmitter} heading="Submitter on OSF" compact />
          ) : null}
          {p.supplements ? (
            <section className="card p-4 text-sm">
              <div className="text-muted text-xs font-semibold tracking-wide uppercase">
                Supplements on OSF
              </div>
              <a
                className="link mt-1 inline-block"
                href={p.supplements.url}
                target="_blank"
                rel="noreferrer"
              >
                {p.supplements.url.replace('https://', '')}
              </a>
              <p className="text-ink-soft mt-1 text-xs">
                {p.supplements.status === 'public'
                  ? 'Public project. OSF Projects close in November 2026.'
                  : p.supplements.status === 'private'
                    ? 'Private project: readers can’t open it.'
                    : p.supplements.status === 'deleted'
                      ? 'Deleted from OSF.'
                      : 'Not checked yet.'}
              </p>
            </section>
          ) : null}
          {p.state === 'withdrawn' ? (
            <section className="card p-4 text-sm">
              <div className="text-ink font-semibold">Withdrawn {formatDate(p.withdrawnAt)}</div>
              <p className="text-ink-soft mt-1">Public reason: {p.withdrawalReason ?? '—'}</p>
            </section>
          ) : open ? (
            <section className="card p-4">
              <h2 className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
                Withdraw this preprint
              </h2>
              <p className="text-ink-soft mt-1 mb-3 text-xs">
                The public page becomes a tombstone with the public reason. Its DOI keeps resolving
                there. Moderators can still read the file.
              </p>
              <WithdrawFields
                kind="withdraw"
                draft={draft}
                setDraft={setDraft}
                vars={{
                  title: p.title,
                  authorName: p.authors[0]?.name ?? 'author',
                  url: `${window.location.origin}/preprint/${p.id}`,
                }}
                showPublic
                messageLabel="Message to the authors"
              />
              {err ? (
                <p role="alert" className="text-accent-700 mt-3 text-sm">
                  {err}
                </p>
              ) : null}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  className="btn btn-danger flex-1"
                  disabled={busy || !draft.publicReason.trim()}
                  onClick={withdraw}
                >
                  {busy ? 'Withdrawing…' : 'Withdraw preprint'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </section>
          ) : (
            <button type="button" className="btn btn-danger w-full" onClick={() => setOpen(true)}>
              Withdraw this preprint…
            </button>
          )}
        </aside>
      </div>
    </div>
  )
}

export default function ModerationPreprint() {
  return (
    <RoleGate need="moderator">
      <PreprintModeration />
    </RoleGate>
  )
}
