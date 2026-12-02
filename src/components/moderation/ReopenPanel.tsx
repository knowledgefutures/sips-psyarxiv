/**
 * Admins take a rejected or declined submission back to the queue, flagged as an appeal, for a
 * new decision: for an appeal that reached them another way (email). An appeal made on the site is
 * answered in its own card (AppealPanel), which hides this. A note for the record, and an optional
 * message to the authors.
 */
import { useState } from 'react'

import { Notice } from '~/components/ui'
import { apiPost } from '~/lib/api-client'

import { Panel } from './frame'

export function ReopenPanel({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (!open)
    return (
      <button type="button" className="btn btn-secondary w-full" onClick={() => setOpen(true)}>
        Reopen for moderation…
      </button>
    )

  const reopen = async () => {
    setBusy(true)
    setErr(null)
    try {
      await apiPost(`/api/moderation/submissions/${id}/reopen`, {
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(message.trim() ? { message: message.trim() } : {}),
      })
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel id="reopen-h" title="Reopen for moderation">
      <p className="text-ink-soft mb-3 text-xs">
        The submission goes back to the queue as awaiting moderation, flagged as an appeal, for a
        new decision. The earlier decision and its message stay in the record.
      </p>
      <label htmlFor="reopen-note" className="label">
        Why it is reopened <span className="text-muted font-normal">(for moderators)</span>
      </label>
      <textarea
        id="reopen-note"
        className="input min-h-16 text-sm"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <label htmlFor="reopen-msg" className="label mt-3">
        Message to the authors <span className="text-muted font-normal">(optional)</span>
      </label>
      <textarea
        id="reopen-msg"
        className="input min-h-20 text-sm"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Your appeal was successful, and your submission will be reviewed again."
      />
      {err ? (
        <Notice tone="error" className="mt-3">
          {err}
        </Notice>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="btn btn-primary flex-1"
          disabled={busy || !note.trim()}
          onClick={reopen}
        >
          {busy ? 'Reopening…' : 'Reopen for moderation'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </Panel>
  )
}
