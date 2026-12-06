/**
 * An author's appeal of a rejection (worker/submissions/appeal.ts), for staff. Admins answer it
 * here, before anything else is done with the decision: Accept appeal reopens the submission
 * (back to the queue, flagged as an appeal), or, for a rejection from OSF's history, which has no
 * file here to go back to the queue with, starts a new draft for the author; Reject appeal sends
 * the authors a message. While it waits, the decision card is locked. Moderators see where it
 * stands.
 */
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { formatDate, Notice } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

import { MessageBlock, Panel } from './frame'
import type { AppealInfo } from './types'

const STATUS: Record<AppealInfo['state'], string> = {
  requested: 'Waiting for an admin',
  denied: 'Appeal rejected',
  granted: 'Appeal accepted',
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
  const [mode, setMode] = useState<'accept' | 'reject' | null>(null)
  const [message, setMessage] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [templateId, setTemplateId] = useState('')
  const waiting = appeal.state === 'requested'
  // Saved answers (Staff → Message templates), for the outcome being written.
  const kind = mode === 'accept' ? 'appeal_accept' : mode === 'reject' ? 'appeal_reject' : null
  const { data } = useQuery({
    queryKey: ['templates', kind],
    queryFn: () =>
      apiGet<{ templates: { id: string; title: string; body: string }[] }>(
        `/api/moderation/templates?kind=${kind}`,
      ),
    enabled: !!kind && isAdmin,
    staleTime: 300_000,
  })
  const templates = data?.templates ?? []

  const answer = async (how: 'accept' | 'reject') => {
    setBusy(true)
    setErr(null)
    const body = {
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    }
    try {
      if (how === 'reject') await apiPost(`/api/moderation/submissions/${id}/appeal/deny`, body)
      else if (fromOsf) await apiPost(`/api/moderation/submissions/${id}/appeal/grant`, body)
      else await apiPost(`/api/moderation/submissions/${id}/reopen`, body)
      setMode(null)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Reopening needs a note for the record; rejecting needs a message to the authors.
  const ready = mode === 'reject' ? !!message.trim() : fromOsf || !!note.trim()

  return (
    <Panel id="appeal-h" title="Appeal" className={`text-sm ${waiting ? 'border-accent-300' : ''}`}>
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
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setMode('accept')
              setTemplateId('')
            }}
          >
            Accept appeal…
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setMode('reject')
              setTemplateId('')
            }}
          >
            Reject appeal…
          </button>
        </div>
      ) : null}

      {waiting && isAdmin && mode ? (
        <div className="mt-3">
          <p className="text-ink-soft mb-3 text-xs">
            {mode === 'reject'
              ? 'The rejection stands, and the authors get your message. The appeal cannot be made again.'
              : fromOsf
                ? 'Decided on OSF, so it cannot go back to the queue here. Accepting starts a new submission for the author, filled in from this one and flagged as an appeal.'
                : 'The submission goes back to the queue as awaiting moderation, flagged as an appeal, for a new decision. The earlier decision and its message stay in the record.'}
          </p>
          {mode === 'accept' && !fromOsf ? (
            <>
              <label htmlFor="appeal-note" className="label">
                Why it is reopened <span className="text-muted font-normal">(for moderators)</span>
              </label>
              <textarea
                id="appeal-note"
                className="input min-h-16 text-sm"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </>
          ) : null}
          {templates.length ? (
            <>
              <label
                htmlFor="appeal-tpl"
                className={`label ${mode === 'accept' && !fromOsf ? 'mt-3' : ''}`}
              >
                Saved message
              </label>
              <select
                id="appeal-tpl"
                className="input text-sm"
                value={templateId}
                onChange={(e) => {
                  const t = templates.find((x) => x.id === e.target.value)
                  setTemplateId(t?.id ?? '')
                  if (t) setMessage(t.body)
                }}
              >
                <option value="">Write my own</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <label
            htmlFor="appeal-msg"
            className={`label ${(mode === 'accept' && !fromOsf) || templates.length ? 'mt-3' : ''}`}
          >
            Message to the authors{' '}
            <span className="text-muted font-normal">
              {mode === 'reject'
                ? '(required)'
                : fromOsf
                  ? '(optional; a standard note is sent otherwise)'
                  : '(optional)'}
            </span>
          </label>
          <textarea
            id="appeal-msg"
            className="input min-h-24 text-sm"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              mode === 'accept' && !fromOsf
                ? 'Your appeal was successful, and your submission will be reviewed again.'
                : undefined
            }
          />
          {mode === 'reject' || fromOsf ? (
            <>
              <label htmlFor="appeal-note" className="label mt-3">
                Note <span className="text-muted font-normal">(for moderators)</span>
              </label>
              <textarea
                id="appeal-note"
                className="input min-h-12 text-sm"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </>
          ) : null}
          {err ? (
            <Notice tone="error" className="mt-3">
              {err}
            </Notice>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !ready}
              onClick={() => void answer(mode)}
            >
              {busy ? 'Sending…' : mode === 'reject' ? 'Reject appeal' : 'Accept appeal'}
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
