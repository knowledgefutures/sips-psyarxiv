/**
 * The trust signals moderators check by hand today and are about to lose with OSF:
 * account age, the ORCID record and what its works are about, history here,
 * other submissions in the queue right now, and solo authorship.
 */
import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react'
import { Link } from 'react-router'

import { formatDate, timeAgo } from '~/components/ui'
import { daysSince } from '~/shared/sql-time'

import { Panel } from './frame'
import { OsfHistoryCard } from './OsfHistoryCard'
import type { OsfHistory, Review } from './types'

function Signal({
  tone,
  label,
  children,
}: {
  tone: 'ok' | 'warn' | 'neutral'
  label: string
  children: React.ReactNode
}) {
  const Icon = tone === 'warn' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : null
  return (
    <div className="flex gap-2 py-1.5">
      <span className="mt-0.5 w-4 shrink-0" aria-hidden="true">
        {Icon ? (
          <Icon className={`h-4 w-4 ${tone === 'warn' ? 'text-amber-700' : 'text-emerald-700'}`} />
        ) : null}
      </span>
      <div className="min-w-0 text-sm">
        <span className="sr-only">
          {tone === 'warn' ? 'Caution: ' : tone === 'ok' ? 'Reassuring: ' : ''}
        </span>
        <span className="text-ink font-medium">{label}</span>{' '}
        <span className="text-ink-soft">{children}</span>
      </div>
    </div>
  )
}

const daysOld = (d: string | null): number | null => (d ? daysSince(d) : null)

export function TrustPanel({ r }: { r: Review }) {
  const t = r.trust
  const ageDays = daysOld(t.accountCreatedAt)
  const history = Object.entries(t.history)
  const orcid = t.orcid
  const catalogHits = r.authors.filter((a) => a.catalogPreprints > 0)
  const fromOsf = r.source === 'osf'

  return (
    <Panel id="trust-h" title="About the submitter">
      <div className="divide-line divide-y">
        <Signal
          tone={
            ageDays == null ? 'neutral' : ageDays < 14 ? 'warn' : ageDays > 365 ? 'ok' : 'neutral'
          }
          label={r.submitter?.name ?? 'Unknown'}
        >
          {t.accountCreatedAt ? (
            <>
              account created {fromOsf ? 'on OSF' : 'here'} {timeAgo(t.accountCreatedAt)} (
              {formatDate(t.accountCreatedAt)}).
              {r.submitterInferred ? (
                <span className="text-muted block text-xs">
                  OSF did not record the submitter; the first author is shown.
                </span>
              ) : null}
            </>
          ) : (
            'account age unknown.'
          )}
          {t.submitterBlocked ? (
            <strong className="text-accent-700 block">This account is blocked.</strong>
          ) : null}
        </Signal>

        <Signal tone={!t.submitterOrcid ? 'warn' : orcid?.worksCount ? 'ok' : 'warn'} label="ORCID">
          {!t.submitterOrcid ? (
            'none given.'
          ) : (
            <>
              <a
                className="link"
                href={`https://orcid.org/${t.submitterOrcid}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.submitterOrcid}
                <ExternalLink className="ml-0.5 inline h-3 w-3" aria-hidden="true" />
              </a>
              {orcid?.error ? (
                <span className="text-muted block text-xs">
                  The ORCID record could not be read: {orcid.error}
                </span>
              ) : orcid ? (
                <>
                  {': '}
                  {orcid.name ? `${orcid.name}, ` : ''}
                  {orcid.worksCount ?? 0} work{orcid.worksCount === 1 ? '' : 's'} listed.
                  {orcid.works.length ? (
                    <ul className="text-ink-soft mt-1 space-y-0.5 text-xs">
                      {orcid.works.slice(0, 6).map((w, i) => (
                        <li key={i} className="line-clamp-1">
                          {w.year ? (
                            <span className="text-muted tabular-nums">{w.year} · </span>
                          ) : null}
                          {w.title}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </Signal>

        <Signal
          tone={t.soloAuthor ? 'warn' : 'neutral'}
          label={t.soloAuthor ? 'Solo author.' : `${r.authors.length} authors,`}
        >
          {t.soloAuthor
            ? 'Less common in psychology; may need closer review.'
            : `${t.authorsWithOrcid} with an ORCID.`}
        </Signal>

        {t.submitterNotAuthor ? (
          <Signal tone="warn" label="Submitter not an author.">
            {r.submitter?.name ?? 'The submitter'} isn’t on the author list, so is submitting for
            the authors.
          </Signal>
        ) : null}

        <Signal tone={catalogHits.length ? 'ok' : 'neutral'} label="On PsyArXiv:">
          {catalogHits.length
            ? catalogHits.map((a) => `${a.name} (${a.catalogPreprints})`).join(', ')
            : 'no author has a preprint here yet under their ORCID.'}
        </Signal>

        {/* With nothing here yet, OSF history means it isn't their first submission: the OSF
            card below says what came before. */}
        {history.length || t.priorWithdrawals || !osfHistory(t.osf) ? (
          <Signal
            tone={
              (t.history['declined'] ?? 0) + (t.history['rejected'] ?? 0) + t.priorWithdrawals > 0
                ? 'warn'
                : 'neutral'
            }
            label="History:"
          >
            {history.length || t.priorWithdrawals ? (
              <>
                {history.map(([state, n]) => `${n} ${state.replace('_', ' ')}`).join(', ')}
                {t.priorWithdrawals
                  ? `${history.length ? '; ' : ''}${t.priorWithdrawals} preprint(s) withdrawn`
                  : ''}
                .
              </>
            ) : (
              'first submission to PsyArXiv.'
            )}
          </Signal>
        ) : null}

        {t.osf ? (
          <div className="py-2">
            <OsfHistoryCard
              h={t.osf}
              heading={fromOsf ? 'Their PsyArXiv history on OSF' : 'The same person on OSF'}
            />
          </div>
        ) : !fromOsf && !t.osfLinked ? (
          <Signal tone="neutral" label="On OSF:">
            {t.submitterOrcid
              ? 'no OSF account has their ORCID, and they haven’t linked an OSF account here. They may be new to PsyArXiv, or have used OSF without this ORCID.'
              : 'they haven’t linked an OSF account here and gave no ORCID, so their OSF history can’t be found.'}
          </Signal>
        ) : null}

        {t.otherPending.length ? (
          <Signal
            tone="warn"
            label={`${t.otherPending.length} more in the queue from this submitter:`}
          >
            <ul className="mt-0.5 space-y-0.5">
              {t.otherPending.slice(0, 5).map((o) => (
                <li key={o.id}>
                  <Link className="link" to={`/staff/submissions/${o.id}`}>
                    {o.title || '(untitled)'}
                  </Link>
                </li>
              ))}
            </ul>
            <Link
              className="link mt-1 inline-block text-xs"
              to={`/staff/submissions?tab=all&submitter=${r.submitter?.id ?? ''}`}
            >
              View all from this submitter
            </Link>
          </Signal>
        ) : null}
      </div>
    </Panel>
  )
}

/** Whether the person did anything on PsyArXiv's OSF instance (submitted, authored, rejected). */
function osfHistory(h: OsfHistory | null): boolean {
  if (!h) return false
  return (
    h.submitted.published + h.submitted.withdrawn + h.authored + h.rejected + h.pendingOnOsf > 0
  )
}
