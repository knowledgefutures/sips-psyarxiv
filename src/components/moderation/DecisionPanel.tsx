/**
 * The decision: four equal choices, none preselected (accidental accepts were
 * "somewhat common" when Accept was the default). Choosing one offers that outcome's canned
 * messages, which fill an editable message to all the authors. The notes of checks marked
 * as a problem go into that message too, where the moderator can edit them.
 */
import { useQuery } from '@tanstack/react-query'
import { Ban, Check, RotateCcw, Send, X } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { Notice } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { CHECKS_PLACEHOLDER, insertNotes, replaceNotes } from '~/shared/checks'
import { ACTIONS, MODERATOR_DECISIONS, type SubmissionAction } from '~/shared/workflow'

import { ChoiceCard, Panel } from './frame'
import type { Template } from './types'

export function fill(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
}

/**
 * Each outcome's box, tinted in its color before anything is chosen so the four read apart at a
 * glance, and one shade deeper with a full-color border once chosen (feedback #210). The icon
 * repeats the color; the label carries the meaning.
 */
export const DECISION_LOOK: Record<string, { base: string; tone: string; icon: ReactNode }> = {
  accept: {
    base: 'border-emerald-200 bg-emerald-50',
    tone: 'peer-checked:border-emerald-600 peer-checked:bg-emerald-100 peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-emerald-600',
    icon: <Check className="h-4 w-4 text-emerald-600" />,
  },
  request_revisions: {
    base: 'border-sky-200 bg-sky-50',
    tone: 'peer-checked:border-sky-600 peer-checked:bg-sky-100 peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-sky-600',
    icon: <RotateCcw className="h-4 w-4 text-sky-600" />,
  },
  reject: {
    base: 'border-accent-200 bg-accent-50',
    tone: 'peer-checked:border-accent-500 peer-checked:bg-accent-100 peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-accent-500',
    icon: <X className="text-accent-500 h-4 w-4" />,
  },
  decline: {
    base: 'border-accent-300 bg-accent-100',
    tone: 'peer-checked:border-accent-700 peer-checked:bg-accent-200 peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-accent-700',
    icon: <Ban className="text-accent-700 h-4 w-4" />,
  },
}

export interface DecisionDraft {
  action: SubmissionAction | null
  templateId: string | null
  message: string
  privateNote: string
  /** The check notes as they went into the message, to swap them when the checks change. */
  notes: string
}

/** A fresh draft for an outcome, keeping the moderators' note. */
export function startDraft(action: SubmissionAction | null, privateNote = ''): DecisionDraft {
  return { action, templateId: null, message: '', privateNote, notes: '' }
}

export function DecisionPanel({
  draft,
  setDraft,
  vars,
  onSend,
  sending,
  error,
  disabled,
  acceptWarning,
  notes = '',
  actions = MODERATOR_DECISIONS,
  title = 'Decision',
  sendLabel,
  extra,
  blocked = false,
}: {
  draft: DecisionDraft
  setDraft: (d: DecisionDraft) => void
  vars: Record<string, string>
  /** The notes of the checks marked as a problem, one paragraph each. */
  notes?: string
  onSend: () => void
  sending: boolean
  error: string | null
  disabled?: string | null
  /** Set when the checks aren't all OK: Accept then asks once more before sending. */
  acceptWarning?: string | null
  /** The outcomes offered; all four by default (a changed decision offers the other three). */
  actions?: SubmissionAction[]
  title?: string
  /** The send button's words for an outcome; "<outcome> and open next" by default. */
  sendLabel?: (action: SubmissionAction) => string
  /** More to fill in once an outcome is chosen, above the button (a changed decision's reason). */
  extra?: ReactNode
  /** Something in `extra` is still missing. */
  blocked?: boolean
}) {
  const custom = actions !== MODERATOR_DECISIONS
  const labelFor = (a: SubmissionAction) => sendLabel?.(a) ?? `${ACTIONS[a].label} and open next`
  const kind = draft.action ? ACTIONS[draft.action].template : undefined
  const { data } = useQuery({
    queryKey: ['templates', kind],
    queryFn: () => apiGet<{ templates: Template[] }>(`/api/moderation/templates?kind=${kind}`),
    enabled: !!kind,
    staleTime: 300_000,
  })
  const templates = data?.templates ?? []
  const [showNote, setShowNote] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const mustConfirm = draft.action === 'accept' && !!acceptWarning
  if (confirming && !mustConfirm) setConfirming(false)

  // A template keeps {{checks}} for the notes to go in.
  const compose = (body: string) =>
    insertNotes(fill(body, { ...vars, checks: CHECKS_PLACEHOLDER }), notes)

  // Picking an outcome with an untouched message fills in its most-used template, or the check
  // notes alone when the outcome has no templates.
  useEffect(() => {
    if (!draft.action || draft.message) return
    const t = templates[0]
    if (t) setDraft({ ...draft, templateId: t.id, message: compose(t.body), notes })
    else if (notes && kind && data) setDraft({ ...draft, message: notes, notes })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [templates, draft.action])

  // Checks marked after the message was filled: swap the notes in place, unless the moderator
  // has edited them (then the button below adds them again).
  const swapped = draft.action ? replaceNotes(draft.message, draft.notes, notes) : null
  useEffect(() => {
    if (!draft.action || draft.notes === notes || swapped === null) return
    setDraft({ ...draft, message: swapped, notes })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [notes])
  const notesStale = !!draft.action && !!draft.message && draft.notes !== notes && !!notes

  const ready = !!draft.action && draft.message.trim().length > 0 && !disabled && !blocked

  return (
    <Panel id={custom ? 'change-h' : 'decide-h'} title={title}>
      {disabled ? <p className="text-ink-soft text-sm">{disabled}</p> : null}
      <fieldset disabled={!!disabled}>
        <legend className="sr-only">Choose an outcome</legend>
        <div className="grid grid-cols-2 gap-2">
          {actions.map((a) => (
            <ChoiceCard
              key={a}
              name={custom ? 'new-decision' : 'decision'}
              checked={draft.action === a}
              onChange={() => setDraft(startDraft(a, draft.privateNote))}
              label={ACTIONS[a].label}
              hint={ACTIONS[a].hint}
              {...(DECISION_LOOK[a] ?? {})}
            />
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
                  message: t ? compose(t.body) : draft.message,
                  notes: t ? notes : draft.notes,
                })
              }}
            >
              <option value="">Write my own</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.id.startsWith('osf-tpl-') && t.usageCount
                    ? ` (used ${t.usageCount.toLocaleString('en')} times on OSF)`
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
              Sent to the submitter and the corresponding author, and kept on the record.
              {draft.notes && draft.message.includes(draft.notes)
                ? ' Includes the notes of the checks marked as a problem.'
                : ''}
            </p>
            {notesStale ? (
              <p className="text-ink-soft mt-1 text-xs">
                The checks changed after you edited the message.{' '}
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    setDraft({ ...draft, message: insertNotes(draft.message, notes), notes })
                  }
                >
                  Add the check notes
                </button>
              </p>
            ) : null}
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
            <button type="button" className="btn-link text-xs" onClick={() => setShowNote(true)}>
              Add a note for moderators
            </button>
          )}
        </div>
      ) : (
        <p className="text-muted mt-3 text-xs">No outcome is preselected.</p>
      )}
      {draft.action && extra ? <div className="mt-3">{extra}</div> : null}

      {error ? (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      ) : null}

      {confirming ? (
        <Notice tone="warning" className="mt-4" title="Accept with checks not all OK?">
          <p>{acceptWarning}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={sending}
              onClick={onSend}
            >
              {sending
                ? 'Sending…'
                : sendLabel
                  ? `${sendLabel('accept')} anyway`
                  : 'Accept anyway and open next'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setConfirming(false)
                document.getElementById('check-h')?.scrollIntoView({ block: 'start' })
              }}
            >
              Back to the checks
            </button>
          </div>
        </Notice>
      ) : (
        <button
          type="button"
          className="btn btn-primary mt-4 w-full"
          disabled={!ready || sending}
          onClick={mustConfirm ? () => setConfirming(true) : onSend}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {sending ? 'Sending…' : draft.action ? labelFor(draft.action) : 'Choose an outcome'}
        </button>
      )}
    </Panel>
  )
}
