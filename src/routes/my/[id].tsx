/** One submission from the author's side: where it stands, its history, and what you can do. */
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { DoiValue } from '~/components/DoiValue'
import { BackLink, PageLoading, StatusPage } from '~/components/public/states'
import {
  errorMessage,
  useSubmission,
  useSubmissionWrite,
  useTimeline,
} from '~/components/submit/api'
import { AppealBox, SubmitAgain } from '~/components/submit/Appeal'
import { Timeline } from '~/components/submit/Timeline'
import { formatDate, Loading, Notice, Page, StateBadge } from '~/components/ui'
import { useDoiStatus } from '~/lib/dois'
import { useDocumentTitle } from '~/lib/title'
import { shownDoi } from '~/shared/dois'
import { authorActions, STATES, TAKEN_BACK, wasTakenBack } from '~/shared/workflow'

/**
 * The accepted version's DOI: being registered, then the DOI (a test one labeled so). One that
 * was refused is "not registered yet": staff see why and send it again.
 */
function VersionDoi({ preprintId, version }: { preprintId: string; version: number }) {
  const { data } = useDoiStatus(preprintId)
  const live = data?.versions.find((v) => v.version === version)
  const shown = shownDoi({ doi: null }, live)
  if (!shown && live?.state !== 'failed') return null
  return (
    <p className="mt-2 text-sm" aria-live="polite">
      <span className="text-muted">DOI: </span>
      {shown ? <DoiValue shown={shown} /> : <span className="text-muted">Not registered yet</span>}
    </p>
  )
}

export default function MySubmission() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const q = useSubmission(id)
  const tl = useTimeline(id)
  const write = useSubmissionWrite(id)
  const navigate = useNavigate()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmRetract, setConfirmRetract] = useState(false)
  useDocumentTitle(q.data ? q.data.title || 'Untitled submission' : null)

  if (q.isLoading) return <PageLoading label="Loading submission" />
  if (q.error || !q.data) {
    return (
      <StatusPage
        title="Submission not found"
        error={q.error ?? 'This submission does not exist, or it is not yours.'}
        actions={
          <Link to="/my" className="btn btn-secondary">
            My preprints
          </Link>
        }
      />
    )
  }
  const sub = q.data
  // A co-author who may only view sees it with no actions.
  const actions = sub.myRole === 'view' ? [] : authorActions(sub.state)
  const takenBack = wasTakenBack(sub)
  const confirming = confirmCancel || confirmRetract

  return (
    <Page width="reading">
      <BackLink to="/my">My preprints</BackLink>

      {params.get('submitted') && sub.state === 'pending' ? (
        <Notice tone="success" title="Submitted. Thank you." className="mb-6">
          Your submission is in the moderation queue. All authors with an email address have been
          sent a confirmation and will be notified of the decision.
        </Notice>
      ) : null}

      <h1 className="text-3xl break-words">{sub.title || 'Untitled submission'}</h1>
      <div className="text-muted mt-2 flex flex-wrap items-center gap-2 text-sm">
        <StateBadge state={sub.state} />
        {sub.version ? <span>Version {sub.version}</span> : null}
        {sub.submittedAt && !takenBack ? (
          <span>Submitted {formatDate(sub.submittedAt)}</span>
        ) : null}
        {sub.decidedAt ? <span>Decided {formatDate(sub.decidedAt)}</span> : null}
      </div>
      {sub.state === 'accepted' && sub.preprintId && sub.version ? (
        <VersionDoi preprintId={sub.preprintId} version={sub.version} />
      ) : null}
      <p className="text-ink-soft mt-3">
        {takenBack ? TAKEN_BACK.description : STATES[sub.state].description}
      </p>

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
        {sub.state === 'rejected' ? <SubmitAgain id={sub.id} /> : null}
        {actions.includes('retract') && !confirming ? (
          // Changing it means taking it back first, so it never changes under a moderator.
          // Confirmed first: a stray click right after submitting took papers out of the queue.
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirmRetract(true)}
          >
            Take back to edit
          </button>
        ) : null}
        {actions.includes('cancel') && !confirming ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirmCancel(true)}
          >
            Cancel submission
          </button>
        ) : null}
      </div>

      {sub.state === 'rejected' ? <AppealBox id={sub.id} className="mt-4" /> : null}

      {confirmRetract ? (
        <div className="card mt-4 p-5 text-sm">
          <p className="text-ink font-medium">Take this out of the moderation queue?</p>
          <p className="text-ink-soft mt-1">
            The moderators will not see it until you submit it again. Only do this if you need to
            change something.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={write.transition.isPending}
              onClick={() =>
                write.transition.mutate('retract', {
                  onSuccess: () => void navigate(`/submit/${sub.id}`),
                })
              }
            >
              Take back to edit
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmRetract(false)}
            >
              Leave it in the queue
            </button>
          </div>
          {write.transition.error ? (
            <p role="alert" className="text-accent-700 mt-2">
              {errorMessage(write.transition.error)}
            </p>
          ) : null}
        </div>
      ) : null}

      {confirmCancel ? (
        <div className="card mt-4 p-5 text-sm">
          <p className="text-ink font-medium">Cancel this submission?</p>
          <p className="text-ink-soft mt-1">
            It will be removed from moderation and cannot be reopened. It was never public, so it
            does not count as a withdrawal.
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
              Keep submission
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
        {tl.data ? (
          <Timeline entries={tl.data.timeline} />
        ) : (
          <Loading label="Loading history" rows={3} />
        )}
      </section>
    </Page>
  )
}
