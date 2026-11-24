/**
 * Request withdrawal of one of your preprints, then follow the request. The reason and every
 * reply stay on record whatever the outcome (crum W3/W4), instead of vanishing into email.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'

import { BackLink, PageLoading, SignInRequired, StatusPage } from '~/components/public/states'
import { errorMessage, useMine, useWithdrawal } from '~/components/submit/api'
import { Timeline } from '~/components/submit/Timeline'
import { ErrorNote, formatDate, Notice, Page, PageHeader } from '~/components/ui'
import { api } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'

const STATE_TEXT = {
  pending: 'With the moderators',
  approved: 'Approved: the preprint is withdrawn',
  declined: 'Declined',
} as const

export default function RequestWithdrawal() {
  const { id: preprintId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const qc = useQueryClient()
  const { data: ctx } = useAppContext()
  const mine = useMine()
  const preprint = mine.data?.preprints.find((p) => p.id === preprintId)
  const requestId = params.get('request') ?? preprint?.withdrawal?.id ?? null
  const thread = useWithdrawal(requestId)
  const [reason, setReason] = useState('')
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (ctx && !ctx.user) {
    return <SignInRequired title="Withdraw a preprint" returnTo={`/my/withdraw/${preprintId}`} />
  }
  if (mine.isLoading) return <PageLoading label="Loading your preprints" rows={3} />
  if (!preprint) {
    return (
      <StatusPage
        title="Withdraw a preprint"
        error="This is not one of your posted preprints. Only the submitter can request a withdrawal."
        actions={
          <Link to="/my" className="btn btn-secondary">
            My preprints
          </Link>
        }
      />
    )
  }

  const w = thread.data
  const canRequest = preprint.state === 'published' && (!w || w.state === 'declined')

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ id: string }>('/api/submissions/withdrawals', {
        method: 'POST',
        body: { preprintId, reason },
      })
      setReason('')
      setParams({ request: r.id })
      await qc.invalidateQueries({ queryKey: ['my-submissions'] })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const sendReply = async () => {
    if (!requestId) return
    setBusy(true)
    setError(null)
    try {
      await api(`/api/submissions/withdrawals/${requestId}/reply`, {
        method: 'POST',
        body: { message: reply },
      })
      setReply('')
      await qc.invalidateQueries({ queryKey: ['withdrawal', requestId] })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page width="reading">
      <BackLink to="/my">My preprints</BackLink>
      <PageHeader
        title="Withdraw a preprint"
        subtitle={
          <>
            <Link to={`/preprint/${preprint.id}`} className="link font-medium">
              {preprint.title}
            </Link>{' '}
            · version {preprint.currentVersion} · first posted {formatDate(preprint.firstPostedAt)}
          </>
        }
      />

      {w ? (
        <section className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl">Your request</h2>
            <span className="text-muted text-sm">
              {STATE_TEXT[w.state]} · requested {formatDate(w.createdAt)}
            </span>
          </div>
          <div className="mt-4">
            <Timeline entries={w.thread} of="withdrawal" />
          </div>
          {w.state === 'pending' ? (
            <div className="border-line mt-5 border-t pt-4">
              <label htmlFor="reply" className="label">
                Add to your request
              </label>
              <textarea
                id="reply"
                rows={3}
                className="input"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary mt-2"
                disabled={!reply.trim() || busy}
                onClick={sendReply}
              >
                Send
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {canRequest ? (
        <section className="mt-6 space-y-4">
          <Notice title="Withdrawal is permanent and public.">
            <p>If an admin approves your request:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>
                The preprint keeps its page, with a banner at the top saying it was withdrawn and a
                short public reason.
              </li>
              <li>
                Its title reads &ldquo;Withdrawn: &hellip;&rdquo; in its metadata, so citation tools
                and indexes show that it was withdrawn.
              </li>
              <li>Readers can no longer download the manuscript.</li>
            </ul>
            <p className="mt-2">What does not happen:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>
                Nothing is deleted. The files are kept, and the moderators can still read them.
              </li>
              <li>The DOI is not deleted. It keeps resolving to the preprint&apos;s page.</li>
            </ul>
            <p className="mt-2">
              An admin reviews each request. If only a correction is needed, a{' '}
              <Link to={`/submit/new?version=${preprint.id}`} className="link">
                new version
              </Link>{' '}
              is usually more appropriate.
            </p>
          </Notice>
          <div>
            <label htmlFor="reason" className="label">
              Reason for withdrawal
              <span className="text-accent-600 ml-1" aria-hidden="true">
                *
              </span>
            </label>
            <textarea
              id="reason"
              rows={5}
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-describedby="reason-hint"
            />
            <p id="reason-hint" className="hint">
              Seen only by the moderators. The public notice gives a short, general reason.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-danger"
            disabled={reason.trim().length < 10 || busy}
            onClick={submit}
          >
            {busy ? 'Sending…' : 'Request withdrawal'}
          </button>
        </section>
      ) : null}

      {error ? (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      ) : null}
    </Page>
  )
}
