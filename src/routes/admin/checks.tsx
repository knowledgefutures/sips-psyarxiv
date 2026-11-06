/**
 * The moderators' checks and what each one tells the authors when it fails (beta feedback #81).
 * A failed check's message goes into the decision message, where the moderator can edit it.
 * Checks are retired, not deleted, because past decisions record their results by key.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { Badge } from '~/components/moderation/frame'
import { ErrorNote, Loading, Notice } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'
import type { ModerationCheck } from '~/shared/checks'

function Editor({ initial, onDone }: { initial: ModerationCheck | null; onDone: () => void }) {
  const [label, setLabel] = useState(initial?.label ?? '')
  const [message, setMessage] = useState(initial?.message ?? '')
  const [err, setErr] = useState<string | null>(null)
  const prefix = initial?.key ?? 'new-check'
  const save = async () => {
    try {
      const body = { label, message }
      if (initial) await api(`/api/admin/checks/${initial.key}`, { method: 'PATCH', body })
      else await apiPost('/api/admin/checks', body)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="border-brand-200 bg-brand-50/40 space-y-3 rounded-md border p-4">
      <div>
        <label htmlFor={`${prefix}-label`} className="label">
          Check <span className="text-muted font-normal">(what the moderator confirms)</span>
        </label>
        <input
          id={`${prefix}-label`}
          className="input"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-message`} className="label">
          Message when it fails
        </label>
        <textarea
          id={`${prefix}-message`}
          className="input min-h-24 text-sm leading-relaxed"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <p className="hint">
          Added to the message to the authors when a moderator marks this check as a problem. Leave
          it empty to add nothing.
        </p>
      </div>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={save}
          disabled={!label.trim()}
        >
          Save
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export default function Checks() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-checks'],
    queryFn: () => apiGet<{ checks: ModerationCheck[] }>('/api/admin/checks'),
  })
  const [editing, setEditing] = useState<string | null>(null)
  const refresh = () => {
    setEditing(null)
    void qc.invalidateQueries({ queryKey: ['admin-checks'] })
    void qc.invalidateQueries({ queryKey: ['checks'] })
  }
  const move = async (list: ModerationCheck[], i: number, dir: -1 | 1) => {
    const next = [...list]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    await api('/api/admin/checks/order', { method: 'PUT', body: { keys: next.map((c) => c.key) } })
    refresh()
  }

  return (
    <AdminFrame
      title="Moderation checks"
      subtitle="What moderators confirm on each submission, and what the authors are told when a check fails."
      actions={
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setEditing('new')}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a check
        </button>
      }
    >
      <p className="text-ink-soft mb-4 max-w-3xl text-sm">
        When a moderator marks a check as a problem and chooses an outcome, the check&apos;s message
        goes into the message to the authors, after the greeting. A template can place it elsewhere
        with <code>{'{{checks}}'}</code>. The moderator can edit the text before sending. Retiring a
        check removes it from new reviews; decisions that recorded it still show it.
      </p>
      {isLoading ? (
        <Loading label="Loading the checks" rows={6} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <ul className="space-y-2">
          {editing === 'new' ? (
            <li>
              <Editor initial={null} onDone={refresh} />
            </li>
          ) : null}
          {(() => {
            const active = data.checks.filter((c) => c.active)
            return data.checks.map((c) => {
              const i = active.indexOf(c)
              return (
                <li key={c.key}>
                  {editing === c.key ? (
                    <Editor initial={c} onDone={refresh} />
                  ) : (
                    <div
                      className={`card flex items-start gap-3 p-3 ${c.active ? '' : 'opacity-60'}`}
                    >
                      <div className="flex w-6 flex-col">
                        {c.active ? (
                          <>
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={i === 0}
                              onClick={() => move(active, i, -1)}
                              aria-label={`Move ${c.label} up`}
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={i === active.length - 1}
                              onClick={() => move(active, i, 1)}
                              aria-label={`Move ${c.label} down`}
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-ink font-medium">{c.label}</span>
                          {!c.active ? <Badge>Retired</Badge> : null}
                        </div>
                        <p className="text-ink-soft mt-1 text-sm whitespace-pre-line">
                          {c.message || <em className="text-muted">No message to the authors.</em>}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditing(c.key)}
                        >
                          Edit<span className="sr-only"> {c.label}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            await api(`/api/admin/checks/${c.key}`, {
                              method: 'PATCH',
                              body: { active: !c.active },
                            })
                            refresh()
                          }}
                        >
                          {c.active ? 'Retire' : 'Restore'}
                          <span className="sr-only"> {c.label}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })
          })()}
          {!data.checks.length && editing !== 'new' ? (
            <li className="text-muted text-sm">No checks yet.</li>
          ) : null}
        </ul>
      )}
    </AdminFrame>
  )
}
