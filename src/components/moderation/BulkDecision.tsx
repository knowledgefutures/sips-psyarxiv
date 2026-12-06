/**
 * One decision for a submitter's whole batch (repeat spam submitters arrive a dozen at
 * a time). Shown on the queue when it is filtered to one submitter. Only Reject and Decline, as
 * the endpoint allows; each submission still gets its own decision, event and email, with its
 * own title and first author filled into the message by the server.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Notice } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import { ACTIONS } from '~/shared/workflow'

import { DECISION_LOOK } from './DecisionPanel'
import { ChoiceCard, Panel } from './frame'
import type { QueueRow, Template } from './types'

type BulkAction = 'reject' | 'decline'
const BULK_ACTIONS: BulkAction[] = ['reject', 'decline']
const MAX = 50
const VERB: Record<BulkAction, string> = { reject: 'Reject', decline: 'Decline' }

export function BulkDecision({ rows, submitterName }: { rows: QueueRow[]; submitterName: string }) {
  const qc = useQueryClient()
  const ids = rows.slice(0, MAX).map((r) => r.id)
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<BulkAction | null>(null)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [privateNote, setPrivateNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{
    done: string[]
    failed: { id: string; error: string }[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { data } = useQuery({
    queryKey: ['templates', action],
    queryFn: () => apiGet<{ templates: Template[] }>(`/api/moderation/templates?kind=${action}`),
    enabled: !!action,
    staleTime: 300_000,
  })
  const templates = data?.templates ?? []

  const choose = (a: BulkAction) => {
    setAction(a)
    setTemplateId(null)
    setMessage('')
    setConfirming(false)
  }

  const send = async () => {
    if (!action) return
    setSending(true)
    setError(null)
    try {
      const res = await apiPost<{ done: string[]; failed: { id: string; error: string }[] }>(
        '/api/moderation/submissions/bulk-decision',
        {
          ids,
          action,
          message,
          privateNote: privateNote || undefined,
          templateId: templateId ?? undefined,
        },
      )
      setResult(res)
      setConfirming(false)
      await qc.invalidateQueries({ queryKey: ['mod-queue'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  if (result) {
    const titles = new Map(rows.map((r) => [r.id, r.title || '(untitled)']))
    return (
      <Notice
        tone={result.failed.length ? 'warning' : 'success'}
        className="mb-4"
        title={`${result.done.length} decided${result.failed.length ? `, ${result.failed.length} not` : ''}`}
      >
        {result.failed.length ? (
          <ul className="mt-1 list-disc pl-5">
            {result.failed.map((f) => (
              <li key={f.id}>
                {titles.get(f.id) ?? f.id}: {f.error}
              </li>
            ))}
          </ul>
        ) : null}
      </Notice>
    )
  }

  if (rows.length < 2) return null

  if (!open) {
    return (
      <div className="mb-4">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
          Decide all {ids.length} together
        </button>
      </div>
    )
  }

  const ready = !!action && message.trim().length > 0

  return (
    <Panel
      id="bulk-h"
      className="mb-4"
      title={`Decide all ${ids.length} from ${submitterName}`}
      action={
        <button type="button" className="btn-link text-sm" onClick={() => setOpen(false)}>
          Close
        </button>
      }
    >
      <p className="text-ink-soft mb-3 text-sm">
        Each submission listed below gets this decision and its own email.
        {rows.length > MAX ? ` The first ${MAX} are included; decide the rest afterward.` : ''}
      </p>
      <fieldset>
        <legend className="sr-only">Choose an outcome</legend>
        <div className="grid grid-cols-2 gap-2">
          {BULK_ACTIONS.map((a) => (
            <ChoiceCard
              key={a}
              name="bulk-decision"
              checked={action === a}
              onChange={() => choose(a)}
              label={ACTIONS[a].label}
              hint={ACTIONS[a].hint}
              {...DECISION_LOOK[a]}
            />
          ))}
        </div>
      </fieldset>

      {action ? (
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="bulk-tpl" className="label">
              Message
            </label>
            <select
              id="bulk-tpl"
              className="input"
              value={templateId ?? ''}
              onChange={(e) => {
                const t = templates.find((x) => x.id === e.target.value)
                setTemplateId(t?.id ?? null)
                if (t) setMessage(t.body.replace(/\{\{\s*checks\s*\}\}\n*/g, '').trim())
              }}
            >
              <option value="">Write my own</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bulk-msg" className="sr-only">
              Message to the authors
            </label>
            <textarea
              id="bulk-msg"
              className="input min-h-32 font-sans text-sm leading-relaxed"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <p className="hint">
              Sent to the submitter and the corresponding author of each submission.{' '}
              <code>{'{{title}}'}</code> and <code>{'{{authorName}}'}</code> are filled in for each
              one.
            </p>
          </div>
          <div>
            <label htmlFor="bulk-note" className="label">
              Note for moderators <span className="text-muted font-normal">(not sent)</span>
            </label>
            <textarea
              id="bulk-note"
              className="input min-h-16 text-sm"
              value={privateNote}
              onChange={(e) => setPrivateNote(e.target.value)}
            />
          </div>
          {error ? <Notice tone="error">{error}</Notice> : null}
          {confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">
                {VERB[action]} all {ids.length} submissions?
              </span>
              <button type="button" className="btn btn-primary" disabled={sending} onClick={send}>
                {sending ? 'Sending…' : `Yes, ${VERB[action].toLowerCase()} all ${ids.length}`}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ready}
              onClick={() => setConfirming(true)}
            >
              {VERB[action]} all {ids.length}
            </button>
          )}
        </div>
      ) : null}
    </Panel>
  )
}
