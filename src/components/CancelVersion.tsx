/**
 * Cancel a new version of a posted preprint that someone else started: only one can be open at a
 * time. For the preprint's submitter and OSF admins (My preprints) and for staff.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { apiPost } from '~/lib/api-client'

import { ErrorNote } from './ui'

export function CancelVersion({
  submissionId,
  invalidate,
}: {
  submissionId: string
  /** The query that lists it. */
  invalidate: readonly string[]
}) {
  const [confirm, setConfirm] = useState(false)
  const qc = useQueryClient()
  const cancel = useMutation({
    mutationFn: () => apiPost(`/api/submissions/${submissionId}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: invalidate }),
  })
  if (!confirm)
    return (
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirm(true)}>
        Cancel their update
      </button>
    )
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      Cancel it? It cannot be reopened.
      <button
        type="button"
        className="btn btn-danger btn-sm"
        disabled={cancel.isPending}
        onClick={() => cancel.mutate()}
      >
        Cancel the update
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
        Keep it
      </button>
      {cancel.error ? <ErrorNote error={cancel.error} /> : null}
    </span>
  )
}
