/** One submission from the author's side: where it stands, its history, and what you can do. */
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'

import {
  errorMessage,
  useSubmission,
  useSubmissionWrite,
  useTimeline,
} from '~/components/submit/api'
import { Timeline } from '~/components/submit/Timeline'
import { ErrorNote, formatDate, Loading, StateBadge } from '~/components/ui'
import { authorActions, STATES } from '~/shared/workflow'

export default function MySubmission() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const q = useSubmission(id)
  const tl = useTimeline(id)
  const write = useSubmissionWrite(id)
  const [confirmCancel, setConfirmCancel] = useState(false)

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) {
    return (
      <div className="page max-w-xl py-16">
        <ErrorNote error={q.error ?? 'Not found'} />
        <Link to="/my" className="btn btn-secondary mt-4">
          My preprints
        </Link>
      </div>
    )
  }
  const sub = q.data
  const actions = authorActions(sub.state)

  return (
    <div className="page max-w-4xl py-10">
      <div className="mb-2 text-sm">
        <Link to="/my" className="link">
          My preprints
        </Link>
      </div>

      {params.get('submitted') && sub.state === 'pending' ? (
        <div
          role="status"
          className="card mb-6 flex items-start gap-3 border-emerald-300 bg-emerald-50 p-4"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="text-sm">
            <div className="font-semibold text-emerald-900">Submitted. Thank you.</div>
            <p className="text-ink-soft">
              It's in the moderation queue. All authors with an email address have been sent a
              confirmation, and you'll hear from us when there's a decision.
            </p>
          </div>
        </div>
      ) : null}

      <h1 className="text-3xl break-words">{sub.title || 'Untitled submission'}</h1>
      <div className="text-muted mt-2 flex flex-wrap items-center gap-2 text-sm">
        <StateBadge state={sub.state} />
        {sub.version ? <span>Version {sub.version}</span> : null}
        {sub.submittedAt ? <span>Submitted {formatDate(sub.submittedAt)}</span> : null}
        {sub.decidedAt ? <span>Decided {formatDate(sub.decidedAt)}</span> : null}
      </div>
      <p className="text-ink-soft mt-3">{STATES[sub.state].description}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        {actions.includes('edit') ? (
          <Link
            to={`/submit/${sub.id}${sub.state === 'revisions_requested' ? '?step=review' : ''}`}
            className="btn btn-primary"
          >
            {sub.state === 'revisions_requested' ? 'Revise and resubmit' : 'Continue editing'}
          </Link>
        ) : (
          <Link to={`/submit/${sub.id}?step=review`} className="btn btn-secondary">
            What you submitted
          </Link>
        )}
        {sub.state === 'accepted' && sub.preprintId ? (
          <Link to={`/preprint/${sub.preprintId}`} className="btn btn-secondary">
            View the preprint
          </Link>
        ) : null}
        {sub.state === 'rejected' ? (
          <Link to="/submit/new" className="btn btn-secondary">
            Start a new submission
          </Link>
        ) : null}
        {actions.includes('cancel') && !confirmCancel ? (
          <button type="button" className="btn btn-ghost" onClick={() => setConfirmCancel(true)}>
            Cancel submission…
          </button>
        ) : null}
      </div>

      {confirmCancel ? (
        <div className="card mt-4 p-4 text-sm">
          <p className="text-ink font-medium">Cancel this submission?</p>
          <p className="text-ink-soft mt-1">
            It leaves moderation and can't be reopened. It was never public, so it does not count as
            a withdrawal.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() =>
                write.transition.mutate('cancel', { onSuccess: () => setConfirmCancel(false) })
              }
            >
              Cancel submission
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmCancel(false)}
            >
              Keep it
            </button>
          </div>
          {write.transition.error ? (
            <p role="alert" className="text-accent-700 mt-2">
              {errorMessage(write.transition.error)}
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="card mt-8 p-5">
        <h2 className="mb-4 text-xl">History</h2>
        {tl.data ? <Timeline entries={tl.data.timeline} /> : <Loading />}
      </section>
    </div>
  )
}
