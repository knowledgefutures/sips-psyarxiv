/**
 * The decision: four equal choices, none preselected (crum M3 — accidental accepts were
 * "somewhat common" when Accept was the default). Choosing one offers that outcome's canned
 * messages (M13), which fill an editable message to all the authors.
 */
import { useQuery } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiGet } from '~/lib/api-client'
import { ACTIONS, MODERATOR_DECISIONS, type SubmissionAction } from '~/shared/workflow'

import type { Template } from './types'

export function fill(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
}

const TONE: Record<string, string> = {
  accept: 'peer-checked:border-emerald-600 peer-checked:bg-emerald-50',
  request_revisions: 'peer-checked:border-sky-600 peer-checked:bg-sky-50',
  reject: 'peer-checked:border-accent-500 peer-checked:bg-accent-50',
  decline: 'peer-checked:border-accent-700 peer-checked:bg-accent-100',
}

export interface DecisionDraft {
  action: SubmissionAction | null
  templateId: string | null
  message: string
  privateNote: string
}

export function DecisionPanel({
  draft,
  setDraft,
  vars,
  onSend,
  sending,
  error,
  disabled,
}: {
  draft: DecisionDraft
  setDraft: (d: DecisionDraft) => void
  vars: Record<string, string>
  onSend: () => void
  sending: boolean
  error: string | null
  disabled?: string | null
}) {
  const kind = draft.action ? ACTIONS[draft.action].template : undefined
  const { data } = useQuery({
    queryKey: ['templates', kind],
    queryFn: () => apiGet<{ templates: Template[] }>(`/api/moderation/templates?kind=${kind}`),
    enabled: !!kind,
    staleTime: 300_000,
  })
  const templates = data?.templates ?? []
  const [showNote, setShowNote] = useState(false)

  // Picking an outcome with an untouched message fills in its most-used template.
  useEffect(() => {
    if (!draft.action || draft.message || !templates.length) return
    const t = templates[0]!
    setDraft({ ...draft, templateId: t.id, message: fill(t.body, vars) })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [templates])

  const ready = !!draft.action && draft.message.trim().length > 0 && !disabled

  return (
    <section aria-labelledby="decide-h" className="card p-4">
      <h2
        id="decide-h"
        className="text-muted font-sans text-sm font-semibold tracking-wide uppercase"
      >
        Decision
      </h2>
      {disabled ? <p className="text-ink-soft mt-2 text-sm">{disabled}</p> : null}
      <fieldset className="mt-2" disabled={!!disabled}>
        <legend className="sr-only">Choose an outcome</legend>
        <div className="grid grid-cols-2 gap-2">
          {MODERATOR_DECISIONS.map((a, i) => (
            <label key={a} className="relative block cursor-pointer">
              <input
                type="radio"
                name="decision"
                value={a}
                checked={draft.action === a}
                onChange={() =>
                  setDraft({
                    action: a,
                    templateId: null,
                    message: '',
                    privateNote: draft.privateNote,
                  })
                }
                className="peer sr-only"
              />
              <span
                className={`border-line bg-surface peer-focus-visible:ring-brand-300 hover:border-brand-300 block h-full rounded-md border px-3 py-2 transition peer-focus-visible:ring-2 ${TONE[a]}`}
              >
                <span className="text-ink flex items-center justify-between text-sm font-semibold">
                  {ACTIONS[a].label}
                  <kbd className="border-line text-muted rounded border px-1 font-mono text-[10px]">
                    {i + 1}
                  </kbd>
                </span>
                <span className="text-ink-soft mt-0.5 block text-xs leading-snug">
                  {ACTIONS[a].hint}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {draft.action ? (
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="tpl" className="label">
              Message
            </label>
            <select
              id="tpl"
              className="input"
              value={draft.templateId ?? ''}
              onChange={(e) => {
                const t = templates.find((x) => x.id === e.target.value)
                setDraft({
                  ...draft,
                  templateId: t?.id ?? null,
                  message: t ? fill(t.body, vars) : draft.message,
                })
              }}
            >
              <option value="">Write my own</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.id.startsWith('osf-tpl-') && t.usageCount
                    ? ` — used ${t.usageCount.toLocaleString('en')} times on OSF`
                    : ''}
                </option>
              ))}
            </select>
            {templates.some((t) => t.id.startsWith('osf-tpl-')) ? (
              <p className="hint">PsyArXiv's own messages from OSF, most used first.</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="msg" className="sr-only">
              Message to the authors
            </label>
            <textarea
              id="msg"
              className="input min-h-40 font-sans text-sm leading-relaxed"
              value={draft.message}
              onChange={(e) => setDraft({ ...draft, message: e.target.value })}
            />
            <p className="hint">
              Sent to every author with an email address, and kept on the record.
            </p>
          </div>
          {showNote || draft.privateNote ? (
            <div>
              <label htmlFor="note" className="label">
                Note for moderators <span className="text-muted font-normal">(not sent)</span>
              </label>
              <textarea
                id="note"
                className="input min-h-16 text-sm"
                value={draft.privateNote}
                onChange={(e) => setDraft({ ...draft, privateNote: e.target.value })}
              />
            </div>
          ) : (
            <button
              type="button"
              className="text-brand-600 text-xs hover:underline"
              onClick={() => setShowNote(true)}
            >
              Add a note for moderators
            </button>
          )}
        </div>
      ) : (
        <p className="text-muted mt-3 text-xs">
          Nothing is selected until you choose. Keys 1–4 choose an outcome.
        </p>
      )}

      {error ? (
        <p role="alert" className="text-accent-700 mt-3 text-sm">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        className="btn btn-primary mt-4 w-full"
        disabled={!ready || sending}
        onClick={onSend}
      >
        <Send className="h-4 w-4" aria-hidden="true" />
        {sending
          ? 'Sending…'
          : draft.action
            ? `${ACTIONS[draft.action].label} and open next`
            : 'Choose an outcome'}
      </button>
    </section>
  )
}
