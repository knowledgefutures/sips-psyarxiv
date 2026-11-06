/**
 * A person's PsyArXiv history on OSF, carried over by the import: when their OSF account was
 * made, whether OSF verified their ORCID, their institution, and what happened to what they
 * submitted. The signal moderators said they'd lose with the move (findings §1.2).
 */
import { AlertTriangle, BadgeCheck, ExternalLink } from 'lucide-react'
import { Link } from 'react-router'

import { formatDate, timeAgo } from '~/components/ui'

import type { OsfHistory } from './types'

const KIND_LABEL: Record<OsfHistory['recent'][number]['kind'], string> = {
  rejected: 'Rejected',
  pending: 'Pending on OSF',
  withdrawn: 'Withdrawn',
  published: 'Published',
}

const KIND_TONE: Record<OsfHistory['recent'][number]['kind'], string> = {
  rejected: 'border-accent-400 bg-accent-50 text-accent-700',
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  withdrawn: 'border-line bg-paper text-ink-soft',
  published: 'border-emerald-300 bg-emerald-50 text-emerald-900',
}

function ageDays(d: string | null): number | null {
  if (!d) return null
  return (Date.now() - new Date(d.replace(' ', 'T') + 'Z').getTime()) / 86_400_000
}

export function OsfHistoryCard({
  h,
  heading = 'On OSF',
  compact = false,
}: {
  h: OsfHistory
  heading?: string
  compact?: boolean
}) {
  const age = ageDays(h.accountCreatedAt)
  const newAccount = age != null && age < 30
  const concerns = h.rejected + h.submitted.withdrawn + h.withdrawalRequests.declined
  const facts: [string, number][] = (
    [
      ['published preprints submitted', h.submitted.published],
      ['published preprints as an author', h.authored],
      ['rejected submissions', h.rejected],
      ['withdrawn preprints', h.submitted.withdrawn],
      [
        'withdrawal requests',
        h.withdrawalRequests.approved +
          h.withdrawalRequests.declined +
          h.withdrawalRequests.pending,
      ],
      ['pending on OSF', h.pendingOnOsf],
    ] as [string, number][]
  ).filter(([, n]) => n > 0)

  return (
    <div className="border-brand-200 bg-brand-50/40 rounded-md border border-dashed p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-brand-700 text-xs font-semibold tracking-wide uppercase">
          {heading}
        </div>
        <a className="link text-xs" href={h.profileUrl} target="_blank" rel="noreferrer">
          OSF profile
          <ExternalLink className="ml-0.5 inline h-3 w-3" aria-hidden="true" />
        </a>
      </div>
      <p className="text-ink mt-1">
        <span className="font-medium">{h.name}</span>
        {h.matchedBy === 'orcid' ? (
          <span className="text-muted"> (matched by ORCID)</span>
        ) : h.matchedBy === 'linked' ? (
          <span className="text-muted"> (OSF account linked by the submitter)</span>
        ) : null}
      </p>
      <ul className="text-ink-soft mt-1 space-y-0.5">
        <li className={newAccount ? 'font-medium text-amber-900' : undefined}>
          {newAccount ? (
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          ) : null}
          {h.accountCreatedAt
            ? `OSF account created ${timeAgo(h.accountCreatedAt)} (${formatDate(h.accountCreatedAt)})`
            : 'OSF account age unknown'}
          {newAccount ? <span className="sr-only"> (a new account)</span> : null}
        </li>
        {h.orcid ? (
          <li>
            ORCID{' '}
            <a
              className="link"
              href={`https://orcid.org/${h.orcid}`}
              target="_blank"
              rel="noreferrer"
            >
              {h.orcid}
            </a>
            {h.orcidVerified ? (
              <span className="ml-1 inline-flex items-center gap-0.5 text-emerald-800">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> verified by OSF
              </span>
            ) : null}
          </li>
        ) : null}
        {h.affiliation ? <li>{h.affiliation}</li> : null}
      </ul>
      {facts.length ? (
        <p className="text-ink mt-2">
          {facts.map(([label, n], i) => (
            <span key={label}>
              {i ? ' · ' : ''}
              <span className="font-semibold tabular-nums">{n}</span> {label}
            </span>
          ))}
        </p>
      ) : (
        <p className="text-muted mt-2">No PsyArXiv submissions on OSF.</p>
      )}
      {concerns > 0 ? (
        <p className="mt-1 text-xs text-amber-900">
          <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden="true" />
          Prior rejections or withdrawals on OSF.
        </p>
      ) : null}
      {!compact && h.recent.length ? (
        <ul className="mt-2 space-y-1.5">
          {h.recent.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="text-xs">
              <span className={`badge mr-1 ${KIND_TONE[r.kind]}`}>{KIND_LABEL[r.kind]}</span>
              <Link className="link" to={r.link}>
                {r.title}
              </Link>{' '}
              <span className="text-muted">{formatDate(r.date)}</span>
              {r.message ? (
                <span className="text-ink-soft mt-0.5 line-clamp-2 block">“{r.message}”</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
