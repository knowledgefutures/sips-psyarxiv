/**
 * An author's appeal of a rejection (worker/submissions/appeal.ts), for staff. Admins answer it:
 * granting one is Reopen (ReopenPanel), or for a rejection from OSF's history, which has no file
 * here to go back to the queue with, a new draft started for the author; turning it down sends
 * the authors a message. Moderators see where it stands.
 */
import { useState } from 'react'

import { formatDate, Notice } from '~/components/ui'
import { apiPost } from '~/lib/api-client'

import { MessageBlock, Panel } from './frame'
import type { AppealInfo } from './types'

const STATUS: Record<AppealInfo['state'], string> = {
  requested: 'Waiting for an admin',
  denied: 'Turned down',
  granted: 'Granted',
}

export function AppealPanel({
  id,
  appeal,
  isAdmin,
  fromOsf,
  onDone,
}: {
  id: string
  appeal: AppealInfo
  isAdmin: boolean
  fromOsf: boolean
  onDone: () => void
}) {
  const [mode, setMode] = useState<'deny' | 'grant' | null>(null)
  const [message, setMessage] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const waiting = appeal.state === 'requested'

  const answer = async (how: 'deny' | 'grant') => {
    setBusy(true)
    setErr(null)
    try {
      await apiPost(`/api/moderation/submissions/${id}/appeal/${how}`, {
        ...(message.trim() ? { message: message.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      setMode(null)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel id="appeal-h" title="Appeal" className="text-sm">
      <p className="text-ink-soft">
        {STATUS[appeal.state]}
        {appeal.at ? ` · appealed ${formatDate(appeal.at, true)}` : ''}
        {appeal.answer ? ` · answered ${formatDate(appeal.answer.at, true)}` : ''}
      </p>
      {appeal.reason ? <MessageBlock label="From the authors">{appeal.reason}</MessageBlock> : null}
      {appeal.answer?.message ? (
        <MessageBlock label="Sent to the authors">{appeal.answer.message}</MessageBlock>
      ) : null}

      {waiting && !isAdmin ? (
        <p className="text-muted mt-2 text-xs">An admin answers appeals.</p>
      ) : null}
      {waiting && isAdmin && !mode ? (
        <>
          <p className="text-muted mt-2 text-xs">
            {fromOsf
              ? 'Decided on OSF, so it cannot go back to the queue here. Granting starts a new submission for the author, filled in from this one and flagged as an appeal.'
              : 'To grant it, reopen the submission below. It goes back to the queue flagged as an appeal.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {fromOsf ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setMode('grant')}
              >
                Grant: start a new submission…
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMode('deny')}
            >
              Turn down…
            </button>
          </div>
        </>
      ) : null}

      {waiting && isAdmin && mode ? (
        <div className="mt-3">
          <label htmlFor="appeal-msg" className="label">
            Message to the authors{' '}
            <span className="text-muted font-normal">
              {mode === 'deny' ? '(required)' : '(optional; a standard note is sent otherwise)'}
            </span>
          </label>
          <textarea
            id="appeal-msg"
            className="input min-h-24 text-sm"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <label htmlFor="appeal-note" className="label mt-3">
            Note <span className="text-muted font-normal">(for moderators)</span>
          </label>
          <textarea
            id="appeal-note"
            className="input min-h-12 text-sm"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {err ? (
            <Notice tone="error" className="mt-3">
              {err}
            </Notice>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || (mode === 'deny' && !message.trim())}
              onClick={() => void answer(mode)}
            >
              {busy ? 'Sending…' : mode === 'deny' ? 'Turn down the appeal' : 'Grant the appeal'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setMode(null)
                setErr(null)
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </Panel>
  )
}
