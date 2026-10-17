/**
 * Request withdrawal of one of your preprints, then follow the request. The reason and every
 * reply stay on record whatever the outcome (crum W3/W4), instead of vanishing into email.
 */
import { useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'

import { errorMessage, useMine, useWithdrawal } from '~/components/submit/api'
import { Timeline } from '~/components/submit/Timeline'
import { ErrorNote, formatDate, Loading } from '~/components/ui'
import { api } from '~/lib/api-client'
import { loginUrl, useAppContext } from '~/lib/context'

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
    return (
      <div className="page max-w-xl py-16">
        <a href={loginUrl()} className="btn btn-primary">
          Sign in
        </a>
      </div>
    )
  }
  if (mine.isLoading) return <Loading />
  if (!preprint) {
    return (
      <div className="page max-w-xl py-16">
        <ErrorNote error="This isn't one of your posted preprints. Only the submitter can request a withdrawal." />
        <Link to="/my" className="btn btn-secondary mt-4">
          My preprints
        </Link>
      </div>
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
    <div className="page max-w-3xl py-10">
      <div className="mb-2 text-sm">
        <Link to="/my" className="link">
          My preprints
        </Link>
      </div>
      <h1 className="text-3xl">Withdraw a preprint</h1>
      <p className="text-ink-soft mt-2">
        <Link to={`/preprint/${preprint.id}`} className="link font-medium">
          {preprint.title}
        </Link>{' '}
        · version {preprint.currentVersion} · first posted {formatDate(preprint.firstPostedAt)}
      </p>

      {w ? (
        <section className="card mt-6 p-5">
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
          <div className="card text-ink-soft flex gap-3 p-4 text-sm">
            <Info className="text-brand-600 mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-2">
              <p>
                <strong className="text-ink">Withdrawal is permanent and public.</strong> The
                preprint is replaced by a notice giving the title, authors and a short reason. Its
                DOI keeps resolving to that notice, and the file is no longer available to readers.
              </p>
              <p>
                A moderator reviews each request. If you only need to fix something, a{' '}
                <Link to={`/submit/new?version=${preprint.id}`} className="link">
                  new version
                </Link>{' '}
                is usually the better route.
              </p>
            </div>
          </div>
          <div>
            <label htmlFor="reason" className="label">
              Why do you want to withdraw it?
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
              For the moderators. The public notice uses a short, general reason.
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
        <p role="alert" className="text-accent-700 mt-3 text-sm">
          {error}
        </p>
      ) : null}
    </div>
  )
}
