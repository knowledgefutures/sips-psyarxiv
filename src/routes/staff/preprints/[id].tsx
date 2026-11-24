import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { DoiPanel } from '~/components/moderation/DoiPanel'
import { Badge, Breadcrumb, Panel } from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { OsfHistoryCard } from '~/components/moderation/OsfHistoryCard'
import { Timeline } from '~/components/moderation/Timeline'
import type { OsfHistory, TimelineEvent } from '~/components/moderation/types'
import {
  EMPTY_WITHDRAW,
  WithdrawFields,
  type WithdrawDraft,
} from '~/components/moderation/WithdrawForm'
/**
 * A published preprint, as moderators see it: its history (submissions, versions, requests)
 * and the withdraw action (crum W1). Moderators can still read a withdrawn preprint (W6).
 */
import { PublicationDoi } from '~/components/PublicationDoi'
import {
  ErrorNote,
  formatDate,
  Loading,
  Notice,
  Page,
  PageHeader,
  StateBadge,
} from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import type { SubmissionState } from '~/shared/workflow'

interface Detail {
  preprint: {
    id: string
    title: string
    state: 'published' | 'withdrawn'
    version: number
    doi: string | null
    publicationDoi: string | null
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

  if (isLoading)
    return (
      <Page>
        <Loading label="Loading the preprint" rows={3} />
      </Page>
    )
  if (error || !data)
    return (
      <Page>
        <ErrorNote error={error ?? 'Not found'} />
      </Page>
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
    <Page>
      <Breadcrumb to="/staff/preprints" label="Preprints">
        {p.id}
      </Breadcrumb>
      <PageHeader
        eyebrow={p.source === 'osf' ? 'From OSF' : 'Submitted here'}
        title={p.title}
        subtitle={p.authors.map((a) => a.name).join(', ')}
        actions={
          <Link to={`/preprint/${p.id}`} className="btn btn-secondary btn-sm">
            Public page
          </Link>
        }
      />
      {done ? (
        <Notice tone="success" className="mb-4">
          {done}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Panel id="pp-versions" title="Versions">
            <ul className="divide-line divide-y text-sm">
              {p.versions.map((v) => (
                <li
                  key={v.version}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    <strong>v{v.version}</strong> · {formatDate(v.postedAt)} ·{' '}
                    <span className="font-mono text-xs">{v.doi}</span>
                    {v.state === 'withdrawn' ? (
                      <span className="ml-2">
                        <Badge tone="danger">Withdrawn</Badge>
                      </span>
                    ) : null}
                    {v.fileRevisions && v.fileRevisions > 1 ? (
                      <span className="ml-2">
                        <Badge>{v.fileRevisions} file revisions on OSF</Badge>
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
          </Panel>
          <DoiPanel preprintId={p.id} />
          <Panel id="pp-journal" title="Journal article">
            <PublicationDoi
              preprintId={p.id}
              publicationDoi={p.publicationDoi}
              invalidate={['mod-preprint', id]}
            />
          </Panel>
          {data.submissions.length ? (
            <Panel id="pp-subs" title="Unpublished submissions">
              <ul className="divide-line divide-y text-sm">
                {data.submissions.map((s) => (
                  <li key={s.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        className="link"
                        to={
                          s.source === 'osf'
                            ? `/staff/decisions/${s.id}`
                            : `/staff/submissions/${s.id}`
                        }
                      >
                        {s.version ? `Version ${s.version}` : 'Submission'} ·{' '}
                        {formatDate(s.submittedAt)}
                      </Link>
                      <span className="flex gap-1.5">
                        {s.source === 'osf' ? <Badge tone="brand">On OSF</Badge> : null}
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
            </Panel>
          ) : null}
          {data.withdrawalRequests.length ? (
            <Panel id="pp-wd" title="Withdrawal requests">
              <ul className="divide-line divide-y text-sm">
                {data.withdrawalRequests.map((w) => (
                  <li key={w.id} className="py-2">
                    <Link className="link" to={`/staff/withdrawals/${w.id}`}>
                      {w.requesterName ?? 'Author'}, {formatDate(w.createdAt)}: {w.state}
                    </Link>
                    {w.source === 'osf' ? (
                      <span className="ml-2">
                        <Badge tone="brand">On OSF</Badge>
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
            </Panel>
          ) : null}
          <Panel id="pp-record" title="Record">
            {p.source === 'osf' ? (
              <p className="text-muted text-xs">
                Entries marked “On OSF” are OSF’s moderation history for this preprint: who
                submitted each version, who decided it, and what they wrote.
              </p>
            ) : null}
            <div className="mt-3">
              <Timeline events={data.events} />
            </div>
          </Panel>
        </div>
        <aside className="space-y-4">
          {data.osfSubmitter ? (
            <OsfHistoryCard h={data.osfSubmitter} heading="Submitter on OSF" compact />
          ) : null}
          {p.supplements ? (
            <Panel id="pp-supp" title="Supplements on OSF" className="text-sm">
              <a
                className="link inline-block"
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
                    ? 'Private project: not accessible to readers.'
                    : p.supplements.status === 'deleted'
                      ? 'Deleted from OSF.'
                      : 'Not checked yet.'}
              </p>
            </Panel>
          ) : null}
          {p.state === 'withdrawn' ? (
            <Panel id="pp-withdrawn" title="Withdrawn" className="text-sm">
              <Badge tone="danger">Withdrawn {formatDate(p.withdrawnAt)}</Badge>
              <p className="text-ink-soft mt-2">Public reason: {p.withdrawalReason ?? '–'}</p>
            </Panel>
          ) : open ? (
            <Panel id="pp-withdraw" title="Withdraw this preprint">
              <p className="text-ink-soft mb-3 text-xs">
                The public page is replaced by a tombstone showing the public reason, and the DOI
                continues to resolve to it. Moderators retain access to the file.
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
                <Notice tone="error" className="mt-3">
                  {err}
                </Notice>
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
            </Panel>
          ) : (
            <button type="button" className="btn btn-danger w-full" onClick={() => setOpen(true)}>
              Withdraw this preprint…
            </button>
          )}
        </aside>
      </div>
    </Page>
  )
}

export default function ModerationPreprint() {
  return (
    <RoleGate need="moderator">
      <PreprintModeration />
    </RoleGate>
  )
}
