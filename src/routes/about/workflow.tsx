/**
 * How moderation works: the diagram, a legend of the states, how decisions work in plain words,
 * and what can happen after posting (versions, withdrawal, removal). The full table of actions,
 * rendered from src/shared/workflow.ts (the same table the Worker enforces), folds below
 * the plain-language section.
 */
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'

import { Page, PageHeader, StateBadge } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { ACTIONS, STATES, type SubmissionAction, type SubmissionState } from '~/shared/workflow'

const ORDER: SubmissionState[] = [
  'draft',
  'pending',
  'revisions_requested',
  'accepted',
  'rejected',
  'declined',
  'canceled',
]

const DECISION_LABEL = {
  accepted: 'Accept',
  revisions_requested: 'Request revisions',
  rejected: 'Reject',
  declined: 'Decline',
} as const

function Box({ state }: { state: SubmissionState }) {
  return (
    <div className="card flex min-w-[8.5rem] flex-col items-center gap-1 px-3 py-2 text-center">
      <StateBadge state={state} />
    </div>
  )
}

function Arrow({ label }: { label: string }) {
  return (
    <div
      className="text-muted flex w-28 shrink-0 flex-col items-center px-1 text-[11px]"
      aria-hidden="true"
    >
      <span className="whitespace-nowrap">{label}</span>
      <ArrowRight className="h-4 w-4" />
    </div>
  )
}

/** The main path drawn as boxes and arrows; the full set of transitions is in the table below. */
function Diagram() {
  return (
    <figure className="card overflow-x-auto p-5">
      <figcaption className="sr-only">
        Diagram: a draft is submitted and becomes awaiting moderation. A moderator then accepts it,
        requests revisions, rejects it, or declines it. Revisions return it to the author, who
        resubmits. The author can cancel at any point before a decision.
      </figcaption>
      <div className="flex min-w-max items-center gap-1">
        <Box state="draft" />
        <Arrow label="Submit" />
        <Box state="pending" />
        <div className="flex flex-col gap-2 pl-1">
          {(['accepted', 'revisions_requested', 'rejected', 'declined'] as const).map((s) => (
            <div key={s} className="flex items-center gap-1">
              <Arrow label={DECISION_LABEL[s]} />
              <Box state={s} />
              {s === 'revisions_requested' ? (
                <span className="text-muted ml-2 text-[11px]">
                  → Resubmit returns it to the queue
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <p className="text-muted mt-4 text-xs" aria-hidden="true">
        From Draft, Awaiting moderation or Revisions requested, the author may cancel:{' '}
        <StateBadge state="canceled" />
      </p>
    </figure>
  )
}

export default function Workflow() {
  // The checks are kept by admins; this lists the ones in use.
  const checks =
    useQuery({
      queryKey: ['public-checks'],
      queryFn: () => apiGet<{ checks: string[] }>('/api/context/checks'),
      staleTime: 300_000,
    }).data?.checks ?? []
  const actions = Object.entries(ACTIONS) as [
    SubmissionAction,
    (typeof ACTIONS)[SubmissionAction],
  ][]
  return (
    <Page>
      <div className="max-w-4xl">
        <PageHeader
          eyebrow="About"
          title="How moderation works"
          subtitle="What happens to a submission, from draft to decision, and what can happen after it is posted."
        />

        <Diagram />

        <section className="mt-10">
          <h2 className="mb-3 text-2xl">Legend</h2>
          <dl className="card divide-line divide-y">
            {ORDER.map((s) => (
              <div
                key={s}
                className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4"
              >
                <dt className="sm:w-48">
                  <StateBadge state={s} />
                </dt>
                <dd className="text-ink-soft text-sm">
                  {STATES[s].description}
                  {STATES[s].terminal ? <span className="text-muted ml-1">(final)</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="prose-body mt-10">
          <h2>How decisions work</h2>
          <ul>
            {/* Worded as the legend above, from STATES in src/shared/workflow.ts. */}
            <li>
              <strong>Reject and decline are different.</strong> Either way the preprint is not
              accepted to the service. A <em>rejected</em> submission's decision is open to appeal;
              a <em>declined</em> submission's is not.
            </li>
            <li>
              <strong>Revisions stay in one submission.</strong> A request for changes goes back to
              the author in the same submission, with the moderator's notes, rather than starting
              over.
            </li>
            <li>
              <strong>Canceling is not withdrawing.</strong> An author can cancel a submission any
              time before it is decided. Nothing was posted, so nothing is withdrawn.
            </li>
            <li>
              <strong>No decision is preselected.</strong> Accept, request revisions, reject, and
              decline are equal choices, so nothing is posted by accident.
            </li>
          </ul>
        </section>
        <div className="mt-4">
          <details className="card">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
              Every action, who may take it, and the states it moves between
            </summary>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Actions on a submission</caption>
                <thead className="border-line bg-paper text-muted border-y text-xs">
                  <tr>
                    <th scope="col" className="px-4 py-2">
                      Action
                    </th>
                    <th scope="col" className="px-4 py-2">
                      Who
                    </th>
                    <th scope="col" className="px-4 py-2">
                      From
                    </th>
                    <th scope="col" className="px-4 py-2">
                      To
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {actions.map(([key, a]) => (
                    <tr key={key} className="border-line border-b align-top last:border-0">
                      <th scope="row" className="px-4 py-3 font-medium">
                        {a.label}
                        <div className="text-muted mt-0.5 text-xs font-normal">{a.hint}</div>
                      </th>
                      <td className="px-4 py-3 capitalize">{a.actor}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {a.from.map((s) => (
                            <StateBadge key={s} state={s} />
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {a.to ? (
                          <StateBadge state={a.to} />
                        ) : (
                          <span className="text-muted">No change</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>

        <section className="prose-body mt-10">
          <h2>After a preprint is posted</h2>
          <h3>New versions</h3>
          <p>
            To post a corrected, revised, or final version (for example, the version a journal
            accepted), submit a new version from the preprint's page. It is moderated like a new
            submission. Once accepted, it is the version readers see first. Earlier versions stay
            available, each at its own address and with its own DOI. A journal article DOI can be
            added at any time without a new version.
          </p>
          <h3>Withdrawal</h3>
          <p>
            Withdrawal is for work that should no longer be relied on, such as a paper with a
            serious error. Authors request it from the preprint's page; an admin reviews the
            request, and admins can also withdraw a preprint themselves. A withdrawn preprint keeps
            its page, with a banner at the top saying it was withdrawn and why, and its title reads
            "Withdrawn: …" in its metadata and DOI record so that citation tools and indexes show
            it. The manuscript and earlier versions usually stay available, and the DOI keeps
            resolving to the page. Being published in a journal, or needing a correction, is not a
            reason to withdraw: post a new version instead.
          </p>
          <h3>Withdrawal with the files removed</h3>
          <p>
            When the files themselves pose a risk to a person or to the public, or raise a copyright
            or legal problem, an admin can also remove them. The preprint is withdrawn in the same
            way, with the same banner, and its page says the files are no longer available.
            Withdrawn preprints are left out of the default search and can be found with the status
            filter.
          </p>
        </section>

        <section className="mt-10">
          <h2 className="mb-3 text-2xl">What a moderator checks</h2>
          <p className="text-ink-soft mb-3 text-sm">
            Each decision records which items the moderator confirmed and which failed, so that a
            resubmission can be reviewed against the earlier findings.
          </p>
          <ol className="card list-decimal space-y-1 py-3 pr-4 pl-9 text-sm">
            {checks.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ol>
        </section>

        <section className="prose-body mt-10">
          <p>
            The rules moderators apply are set out in the <Link to="/about/policies">policies</Link>
            . Questions about this workflow may be sent to{' '}
            <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a>. Authors
            can start at <Link to="/submit">Publish a preprint</Link>.
          </p>
        </section>
      </div>
    </Page>
  )
}
