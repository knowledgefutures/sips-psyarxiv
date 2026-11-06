/**
 * The submission state machine, rendered from src/shared/workflow.ts — the same table the
 * Worker enforces and the buttons are drawn from (crum V7).
 */
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'

import { Page, PageHeader, StateBadge } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import {
  ACTIONS,
  PREPRINT_ACTIONS,
  STATES,
  type SubmissionAction,
  type SubmissionState,
} from '~/shared/workflow'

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
          subtitle="The states a submission can be in, the actions that move it between them, and who may take each action. The site enforces this table."
        />

        <Diagram />

        <section className="mt-10">
          <h2 className="mb-3 text-2xl">States</h2>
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

        <section className="mt-10">
          <h2 className="mb-3 text-2xl">Actions</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Actions on a submission</caption>
              <thead className="border-line bg-paper text-muted border-b text-xs">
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
        </section>

        <section className="mt-10">
          <h2 className="mb-3 text-2xl">After publication</h2>
          <ul className="card divide-line divide-y">
            {Object.values(PREPRINT_ACTIONS).map((a) => (
              <li key={a.label} className="px-4 py-3 text-sm">
                <span className="font-medium">{a.label}</span>{' '}
                <span className="text-muted">({a.actor})</span>
                <div className="text-ink-soft">{a.hint}</div>
              </li>
            ))}
          </ul>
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
          <h2>Design decisions</h2>
          <ul>
            <li>
              <strong>Reject and decline are distinct.</strong> <em>Reject</em> means "not in this
              form; you may submit again". <em>Decline</em> means "please do not send this back",
              and closes the work to resubmission.
            </li>
            <li>
              <strong>Revisions stay in one submission.</strong> A request for changes goes back to
              the author in the same submission, with the moderator's notes and checklist, rather
              than starting over.
            </li>
            <li>
              <strong>Cancelling is not withdrawing.</strong> An author who pulls a submission
              before it is decided cancels it. Only a public preprint can be withdrawn, so
              withdrawal figures count only retractions of posted work.
            </li>
            <li>
              <strong>Versions come only from a published preprint.</strong> A new version is
              moderated like a new submission, numbered next in sequence when it is submitted, one
              at a time. Nothing can be versioned on top of a rejected submission.
            </li>
            <li>
              <strong>No decision is preselected.</strong> Accept, request revisions, reject, and
              decline are equal choices; nothing is published by pressing Enter.
            </li>
          </ul>
          <p>
            Questions about this workflow may be sent to{' '}
            <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a>. Authors
            can start at <Link to="/submit">Submit a preprint</Link>.
          </p>
        </section>
      </div>
    </Page>
  )
}
