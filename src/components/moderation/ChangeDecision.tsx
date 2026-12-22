/**
 * Changing a decision after it was taken (shared/decision-change.ts): the moderator who took it,
 * or an admin. The new outcome is chosen as any decision is, with its checks and its message to
 * the authors, plus a note for the record saying why; a last confirm names both decisions. An
 * accept whose DOI has gone to Crossref can't be changed: the panel says to withdraw instead.
 */
import { useState } from 'react'

import { Notice } from '~/components/ui'
import { apiPost } from '~/lib/api-client'
import { checkNotes, type ChecklistValue } from '~/shared/checks'
import { ACTION_FOR_STATE } from '~/shared/decision-change'
import { ACTIONS, type SubmissionState } from '~/shared/workflow'

import { ChecklistPanel } from './ChecklistPanel'
import { checksWarning, useActiveChecks } from './checks'
import { DecisionPanel, startDraft, type DecisionDraft } from './DecisionPanel'
import type { Review } from './types'

export function ChangeDecision({
  r,
  vars,
  onDone,
}: {
  r: Review
  vars: Record<string, string>
  onDone: (state: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DecisionDraft>(() => startDraft(null))
  const [checklist, setChecklist] = useState<Record<string, ChecklistValue>>({})
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const checks = useActiveChecks()
  const rule = r.change
  if (!rule) return null
  const current = ACTION_FOR_STATE[r.submission.state as SubmissionState]
  const currentLabel = current ? STATE_WORDS[current] : r.submission.state

  if (!rule.ok) {
    return (
      <p className="text-muted text-xs" id="change-h">
        To change this decision: {rule.reason}
      </p>
    )
  }
  if (!open) {
    return (
      <button type="button" className="btn btn-secondary w-full" onClick={() => setOpen(true)}>
        Change decision…
      </button>
    )
  }

  const send = async () => {
    if (!draft.action) return
    setSending(true)
    setError(null)
    try {
      const res = await apiPost<{ state: string }>(
        `/api/moderation/submissions/${r.submission.id}/change-decision`,
        {
          action: draft.action,
          message: draft.message,
          contentKey: r.contentKey,
          note: reason.trim(),
          ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
          checklist,
          ...(draft.templateId ? { templateId: draft.templateId } : {}),
        },
      )
      setConfirming(false)
      onDone(res.state)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setConfirming(false)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      <ChecklistPanel
        checks={checks}
        value={checklist}
        onChange={setChecklist}
        previous={r.lastChecklist}
      />
      <DecisionPanel
        title="Change the decision"
        actions={rule.targets}
        draft={draft}
        setDraft={setDraft}
        vars={vars}
        onSend={() => setConfirming(true)}
        sending={sending}
        error={error}
        acceptWarning={checksWarning(checks, checklist)}
        notes={checkNotes(checks, checklist)}
        sendLabel={(a) => `Change to ${ACTIONS[a].label}`}
        blocked={!reason.trim()}
        extra={
          <div>
            <label htmlFor="change-reason" className="label">
              Why the decision is changing{' '}
              <span className="text-muted font-normal">(for the record, not sent)</span>
            </label>
            <textarea
              id="change-reason"
              className="input min-h-16 text-sm"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Clicked Reject by mistake; meant to accept."
            />
            <p className="hint">
              The authors get the new message, opening with “This replaces our decision of …”.
              {r.submission.state === 'accepted'
                ? ' The preprint comes out of the catalog before its DOI is registered.'
                : ''}
            </p>
          </div>
        }
      />
      {confirming && draft.action ? (
        <Notice
          tone="warning"
          title={`Change from ${currentLabel} to ${STATE_WORDS[draft.action] ?? ACTIONS[draft.action].label}?`}
        >
          <p>
            The earlier decision stays in the record, marked as replaced.
            {r.submission.state === 'accepted'
              ? ' The preprint will no longer be public.'
              : draft.action === 'accept'
                ? ' The preprint will be posted and get its DOI.'
                : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={sending}
              onClick={send}
            >
              {sending ? 'Changing…' : 'Change the decision'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirming(false)}
            >
              Back
            </button>
          </div>
        </Notice>
      ) : null}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          setOpen(false)
          setConfirming(false)
          setDraft(startDraft(null))
        }}
      >
        Keep the decision as it is
      </button>
    </div>
  )
}

const STATE_WORDS: Record<string, string> = {
  accept: 'Accepted',
  request_revisions: 'Revisions requested',
  reject: 'Rejected',
  decline: 'Declined',
}
