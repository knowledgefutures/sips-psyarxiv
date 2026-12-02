/**
 * What an author can do about a rejection (worker/submissions/appeal.ts): appeal it, once, within
 * 30 days, and see where the appeal stands; or submit it again as a new submission, filled in
 * from this one. For OSF's history too, which has no page of its own here.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { formatDate, Notice } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import type { AppealRule } from '~/shared/appeals'

import { errorMessage } from './api'

interface AppealResponse {
  rule: AppealRule
  appeal: {
    state: 'requested' | 'denied' | 'granted'
    at: string | null
    reason: string | null
    answer: { message: string | null; at: string } | null
  } | null
  canSubmitAgain: boolean
}

const MIN_REASON = 20

/** "Submit again": a new draft from this submission, opened for editing. */
export function SubmitAgain({ id, small = false }: { id: string; small?: boolean }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: () => apiPost<{ id: string }>(`/api/submissions/${id}/submit-again`),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['my-submissions'] })
      void navigate(`/submit/${r.id}`)
    },
  })
  return (
    <>
      <button
        type="button"
        className={`btn btn-secondary ${small ? 'btn-sm' : ''}`}
        title="Starts a new submission with this one's details, authors, and file, for you to change."
        disabled={m.isPending}
        onClick={() => m.mutate()}
      >
        {m.isPending ? 'Starting…' : 'Submit again'}
      </button>
      {m.error ? (
        <p role="alert" className="text-accent-700 basis-full text-sm">
          {errorMessage(m.error)}
        </p>
      ) : null}
    </>
  )
}

/** The appeal: a short form while it can be asked, then where it stands. */
export function AppealBox({ id, className = '' }: { id: string; className?: string }) {
  const qc = useQueryClient()
  const key = ['submission-appeal', id]
  const q = useQuery({
    queryKey: key,
    queryFn: () => apiGet<AppealResponse>(`/api/submissions/${id}/appeal`),
  })
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const m = useMutation({
    mutationFn: () => apiPost(`/api/submissions/${id}/appeal`, { reason: reason.trim() }),
    onSuccess: () => {
      setOpen(false)
      void qc.invalidateQueries({ queryKey: key })
      void qc.invalidateQueries({ queryKey: ['submission-timeline', id] })
    },
  })
  if (!q.data) return null
  const { rule, appeal } = q.data

  if (appeal) {
    const answered = appeal.answer
    return (
      <Notice
        tone={
          appeal.state === 'denied' ? 'warning' : appeal.state === 'granted' ? 'success' : 'info'
        }
        title={
          appeal.state === 'requested'
            ? 'Your appeal is with the moderators'
            : appeal.state === 'denied'
              ? 'Your appeal was not successful'
              : 'Your appeal was successful'
        }
        className={className}
      >
        <p>
          {appeal.at ? `You appealed on ${formatDate(appeal.at)}.` : ''}
          {appeal.state === 'requested' ? ' We will email you when an admin has answered it.' : ''}
          {answered ? ` Answered ${formatDate(answered.at)}.` : ''}
        </p>
        {answered?.message ? <p className="mt-2 whitespace-pre-line">{answered.message}</p> : null}
      </Notice>
    )
  }

  if (!rule.ok) {
    return rule.status === 'closed' ? (
      <p className={`text-muted text-sm ${className}`}>{rule.reason}</p>
    ) : null
  }

  if (!open) {
    return (
      <p className={`text-ink-soft text-sm ${className}`}>
        If you think this decision was wrong, you can{' '}
        <button type="button" className="link" onClick={() => setOpen(true)}>
          appeal it
        </button>{' '}
        until {formatDate(rule.until)}.
      </p>
    )
  }

  const short = reason.trim().length < MIN_REASON
  return (
    <div className={`card p-5 text-sm ${className}`}>
      <h2 className="text-lg">Appeal this decision</h2>
      <p className="text-ink-soft mt-1">
        An admin reads your appeal and either reopens the submission for a new decision or explains
        why the decision stands. You can appeal a decision once.
      </p>
      <label htmlFor={`appeal-${id}`} className="label mt-3">
        Why the decision should be reconsidered
      </label>
      <textarea
        id={`appeal-${id}`}
        className="input min-h-28"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={5000}
      />
      {m.error ? (
        <p role="alert" className="text-accent-700 mt-2">
          {errorMessage(m.error)}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={short || m.isPending}
          title={short ? `Write at least ${MIN_REASON} characters` : undefined}
          onClick={() => m.mutate()}
        >
          {m.isPending ? 'Sending…' : 'Send appeal'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
