/**
 * Admins' labels on beta feedback ("Tabled", "Aspirational"): a chip, the toggles on an open
 * note, and the panel where labels are added, renamed, recoloured, reordered and deleted.
 * Labels sit beside the status; testers never see them.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'

import { api, apiGet, apiPost } from '~/lib/api-client'
import { FEEDBACK_LABEL_COLORS, type FeedbackLabelColor } from '~/shared/feedback'

export interface FeedbackLabel {
  id: string
  name: string
  color: FeedbackLabelColor
  position: number
  /** Notes carrying it, across every status. */
  count: number
}

/**
 * A label's shape: small and square-cornered, a faint tint with a colour square, where statuses
 * are rounded pills; quieter than a status, since labels are the least of a row.
 */
export const TAG =
  'inline-flex items-center gap-1 rounded-sm border px-1.5 py-px text-[0.6875rem] leading-4 font-medium'

const LABEL_CLASS: Record<FeedbackLabelColor, string> = {
  gray: 'border-slate-200 bg-slate-50 text-slate-700',
  indigo: 'border-indigo-100 bg-indigo-50/60 text-indigo-800',
  teal: 'border-teal-100 bg-teal-50/60 text-teal-800',
  violet: 'border-violet-100 bg-violet-50/60 text-violet-800',
  rose: 'border-rose-100 bg-rose-50/60 text-rose-800',
  orange: 'border-orange-100 bg-orange-50/60 text-orange-800',
}

/** The colour square at the start of a label. */
const LABEL_DOT: Record<FeedbackLabelColor, string> = {
  gray: 'bg-slate-400',
  indigo: 'bg-indigo-400',
  teal: 'bg-teal-500',
  violet: 'bg-violet-400',
  rose: 'bg-rose-400',
  orange: 'bg-orange-400',
}

function Dot({ color }: { color: FeedbackLabelColor }) {
  return (
    <span
      className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${LABEL_DOT[color] ?? LABEL_DOT.gray}`}
      aria-hidden="true"
    />
  )
}

const COLOR_NAME: Record<FeedbackLabelColor, string> = {
  gray: 'Slate',
  indigo: 'Indigo',
  teal: 'Teal',
  violet: 'Violet',
  rose: 'Rose',
  orange: 'Orange',
}

/**
 * A select drawn as a small secondary button, so it sits level with the buttons beside it (a
 * plain `.input` select is a full form-field height).
 */
export function ButtonSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="btn btn-secondary btn-sm cursor-pointer appearance-none pr-7"
      >
        {children}
      </select>
      <ChevronDown
        className="text-muted pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2"
        aria-hidden="true"
      />
    </span>
  )
}

/** A text field the height of a small button, for the label editor's rows. */
const SMALL_INPUT = 'input min-h-0 py-1 text-sm'

const LABELS_KEY = ['admin-feedback-labels']

export function useLabels() {
  return useQuery({
    queryKey: LABELS_KEY,
    queryFn: () => apiGet<{ labels: FeedbackLabel[] }>('/api/admin/feedback-labels'),
    select: (d) => d.labels,
  })
}

function refresh(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: LABELS_KEY })
  void qc.invalidateQueries({ queryKey: ['admin-feedback'] })
}

/**
 * Add a label to, or take it off, some notes. The list shows the change at once and is
 * refetched afterwards.
 */
export async function applyLabel(
  qc: QueryClient,
  feedbackIds: string[],
  labelId: string,
  add: boolean,
) {
  const ids = new Set(feedbackIds)
  qc.setQueriesData<{ feedback: { id: string; labelIds: string[] }[] }>(
    { queryKey: ['admin-feedback'] },
    // The same key prefix also holds the note index, which has no `feedback` list.
    (old) =>
      old?.feedback && {
        ...old,
        feedback: old.feedback.map((f) =>
          !ids.has(f.id)
            ? f
            : {
                ...f,
                labelIds: add
                  ? [...new Set([...f.labelIds, labelId])]
                  : f.labelIds.filter((l) => l !== labelId),
              },
        ),
      },
  )
  try {
    await apiPost('/api/admin/feedback/labels', { feedbackIds, labelId, add })
  } finally {
    refresh(qc)
  }
}

/** A label as a small tag; a button that filters the list when `onClick` is given. */
export function LabelChip({
  label,
  onClick,
  title,
}: {
  label: Pick<FeedbackLabel, 'name' | 'color'>
  onClick?: () => void
  title?: string
}) {
  const cls = `${TAG} ${LABEL_CLASS[label.color] ?? LABEL_CLASS.gray}`
  if (!onClick)
    return (
      <span className={cls}>
        <Dot color={label.color} />
        {label.name}
      </span>
    )
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${cls} hover:underline focus-visible:underline`}
    >
      <Dot color={label.color} />
      {label.name}
    </button>
  )
}

/** A new label's name, typed in place; returns the new label's id. */
async function createLabel(qc: QueryClient, name: string, color?: FeedbackLabelColor) {
  const { id } = await apiPost<{ id: string }>('/api/admin/feedback-labels', { name, color })
  refresh(qc)
  return id
}

function NewLabelForm({
  onCreated,
  compact = false,
}: {
  onCreated?: (id: string) => void
  compact?: boolean
}) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [color, setColor] = useState<FeedbackLabelColor>('gray')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      const id = await createLabel(qc, name.trim(), compact ? undefined : color)
      setName('')
      onCreated?.(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the label')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2">
      <input
        aria-label="New label name"
        autoFocus={compact}
        className={`${SMALL_INPUT} ${compact ? 'w-36' : 'w-48'}`}
        placeholder="New label"
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {compact ? null : <ColorSelect value={color} onChange={setColor} label="New label colour" />}
      <button
        type="submit"
        className="btn btn-secondary btn-sm gap-1"
        disabled={busy || !name.trim()}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        Add
      </button>
      {error ? (
        <span role="alert" className="text-accent-700 text-xs">
          {error}
        </span>
      ) : null}
    </form>
  )
}

function ColorSelect({
  value,
  onChange,
  label,
}: {
  value: FeedbackLabelColor
  onChange: (c: FeedbackLabelColor) => void
  label: string
}) {
  return (
    <ButtonSelect label={label} value={value} onChange={(c) => onChange(c as FeedbackLabelColor)}>
      {FEEDBACK_LABEL_COLORS.map((c) => (
        <option key={c} value={c}>
          {COLOR_NAME[c]}
        </option>
      ))}
    </ButtonSelect>
  )
}

/**
 * An open note's labels: every label as a toggle, pressed when the note has it, and a box to
 * add a new one, which goes straight onto the note.
 */
export function NoteLabels({
  noteId,
  number,
  labelIds,
  labels,
}: {
  noteId: string
  number: number | null
  labelIds: string[]
  labels: FeedbackLabel[]
}) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const has = new Set(labelIds)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {labels.map((l) => {
        const on = has.has(l.id)
        return (
          <button
            key={l.id}
            type="button"
            aria-pressed={on}
            onClick={() => void applyLabel(qc, [noteId], l.id, !on)}
            className={`${TAG} ${
              on
                ? LABEL_CLASS[l.color]
                : 'text-muted hover:text-ink-soft border-dashed border-slate-300 bg-transparent hover:border-slate-400'
            }`}
          >
            {on ? <X className="h-2.5 w-2.5" aria-hidden="true" /> : <Dot color={l.color} />}
            {l.name}
            <span className="sr-only">
              {on ? `, on note #${number}; remove` : `; add to note #${number}`}
            </span>
          </button>
        )
      })}
      {adding ? (
        <NewLabelForm
          compact
          onCreated={(id) => {
            setAdding(false)
            void applyLabel(qc, [noteId], id, true)
          }}
        />
      ) : (
        <button
          type="button"
          className="text-muted hover:text-ink inline-flex items-center gap-0.5 text-xs underline"
          onClick={() => setAdding(true)}
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          New label
        </button>
      )}
    </div>
  )
}

/** One label in the manager: rename in place, recolour, move up or down, delete. */
function LabelRow({
  label,
  first,
  last,
  move,
}: {
  label: FeedbackLabel
  first: boolean
  last: boolean
  move: (dir: -1 | 1) => void
}) {
  const qc = useQueryClient()
  const [name, setName] = useState(label.name)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const save = async (patch: { name?: string; color?: FeedbackLabelColor }) => {
    setError(null)
    try {
      await api(`/api/admin/feedback-labels/${label.id}`, { method: 'PATCH', body: patch })
      refresh(qc)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
      setName(label.name)
    }
  }
  const rename = () => {
    const next = name.trim()
    if (!next) setName(label.name)
    else if (next !== label.name) void save({ name: next })
  }
  const remove = async () => {
    await api(`/api/admin/feedback-labels/${label.id}`, { method: 'DELETE' })
    refresh(qc)
  }
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5">
      <span className="w-28 shrink-0">
        <LabelChip label={{ name: label.name, color: label.color }} />
      </span>
      <label className="sr-only" htmlFor={`label-name-${label.id}`}>
        Name of label {label.name}
      </label>
      <input
        id={`label-name-${label.id}`}
        className={`${SMALL_INPUT} w-44`}
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={rename}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setName(label.name)
        }}
      />
      <ColorSelect
        value={label.color}
        onChange={(color) => void save({ color })}
        label={`Colour of label ${label.name}`}
      />
      <span className="text-muted w-16 text-xs tabular-nums">
        {label.count} note{label.count === 1 ? '' : 's'}
      </span>
      <span className="flex">
        <button
          type="button"
          className="btn btn-ghost btn-sm px-1.5"
          disabled={first}
          onClick={() => move(-1)}
          aria-label={`Move ${label.name} up`}
        >
          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm px-1.5"
          disabled={last}
          onClick={() => move(1)}
          aria-label={`Move ${label.name} down`}
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>
      {confirming ? (
        <span className="flex items-center gap-2 text-xs">
          <span>
            Delete
            {label.count
              ? `, and take it off ${label.count} note${label.count === 1 ? '' : 's'}`
              : ''}
            ?
          </span>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void remove()}>
            Delete
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="btn btn-ghost btn-sm text-muted"
          onClick={() => setConfirming(true)}
        >
          Delete<span className="sr-only"> label {label.name}</span>
        </button>
      )}
      {error ? (
        <span role="alert" className="text-accent-700 w-full text-xs">
          {error}
        </span>
      ) : null}
    </li>
  )
}

/** Every label, in the order groups appear, with a box to add one. */
export function LabelManager({ labels }: { labels: FeedbackLabel[] }) {
  const qc = useQueryClient()
  const move = async (i: number, dir: -1 | 1) => {
    const ids = labels.map((l) => l.id)
    const j = i + dir
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    qc.setQueryData<{ labels: FeedbackLabel[] }>(LABELS_KEY, (old) =>
      old ? { labels: ids.map((id) => old.labels.find((l) => l.id === id)!) } : old,
    )
    await api('/api/admin/feedback-labels/order', { method: 'PUT', body: { ids } })
    refresh(qc)
  }
  return (
    <div className="card mb-3 p-3 text-sm">
      <p className="text-muted mb-2 text-xs">
        Labels sort notes into bins beside their status. A note can carry several. Testers don’t see
        them. Groups follow this order.
      </p>
      {labels.length ? (
        <ul className="divide-line mb-3 divide-y">
          {labels.map((l, i) => (
            <LabelRow
              key={`${l.id}:${l.name}`}
              label={l}
              first={i === 0}
              last={i === labels.length - 1}
              move={(dir) => void move(i, dir)}
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted mb-3">No labels yet.</p>
      )}
      <NewLabelForm />
    </div>
  )
}
