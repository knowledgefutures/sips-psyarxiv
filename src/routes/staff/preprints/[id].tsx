import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { CancelVersion } from '~/components/CancelVersion'
import { DoiPanel } from '~/components/moderation/DoiPanel'
import { Badge, Breadcrumb, Panel } from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { OsfHistoryCard } from '~/components/moderation/OsfHistoryCard'
import { TakedownPanel, type Takedown } from '~/components/moderation/TakedownPanel'
import { Timeline } from '~/components/moderation/Timeline'
import type { OsfHistory, TimelineEvent } from '~/components/moderation/types'
/**
 * A preprint, as staff see it: its history (submissions, versions, requests) and, for admins,
 * the withdraw, remove-files, restore and purge actions. The files
 * of one withdrawn with its files removed are for admins.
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
import { apiGet } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'
import { useDocumentTitle } from '~/lib/title'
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
    purgedAt: string | null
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
  takedown: Takedown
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
  /** A new version an author has open, not with the moderators yet. */
  openVersion: {
    id: string
    state: string
    createdAt: string
    startedBy: string | null
  } | null
  osfSubmitter: OsfHistory | null
}

function PreprintModeration() {
  const { id = '' } = useParams()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['mod-preprint', id],
    queryFn: () => apiGet<Detail>(`/api/moderation/preprints/${id}`),
  })
  useDocumentTitle(data?.preprint.title)
  const { data: ctx } = useAppContext()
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
                    <strong>v{v.version}</strong> · {formatDate(v.postedAt)}
                    {v.doi ? (
                      <>
                        {' · '}
                        <a
                          href={doiUrl(v.doi)}
                          target="_blank"
                          rel="noreferrer"
                          className="link font-mono text-xs break-all"
                        >
                          {doiUrl(v.doi)}
                        </a>
                      </>
                    ) : null}
                    {v.state !== 'published' ? (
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
                      {data.takedown.filesRemovedAt ? 'Read (admins only)' : 'File'}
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
          {data.openVersion ? (
            <Panel id="pp-open" title="New version in progress" className="text-sm">
              <p className="text-ink-soft mb-2">
                Started by {data.openVersion.startedBy ?? 'an author'},{' '}
                {formatDate(data.openVersion.createdAt)}. No other new version can be started until
                it is decided or canceled.
              </p>
              <CancelVersion submissionId={data.openVersion.id} invalidate={['mod-preprint', id]} />
            </Panel>
          ) : null}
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
                        {s.source === 'osf' ? <Badge tone="brand">From OSF</Badge> : null}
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
                        <Badge tone="brand">From OSF</Badge>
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
          <TakedownPanel
            p={p}
            takedown={data.takedown}
            isAdmin={!!ctx?.capabilities.isAdmin}
            onDone={(message) => {
              setDone(message)
              void refetch()
            }}
          />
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
