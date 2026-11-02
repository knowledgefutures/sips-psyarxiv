/**
 * Admins' labels on beta feedback ("Tabled", "Aspirational"): a chip, the toggles on an open
 * note, and the panel where labels are added, renamed, recoloured, reordered and deleted.
 * Labels sit beside the status; testers never see them.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'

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

/** Badge classes for each colour, from the same palette as the status badges. */
const LABEL_CLASS: Record<FeedbackLabelColor, string> = {
  gray: 'border-line bg-paper text-ink-soft',
  blue: 'border-sky-300 bg-sky-50 text-sky-900',
  green: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  amber: 'border-amber-300 bg-amber-50 text-amber-900',
  red: 'border-rose-300 bg-rose-50 text-rose-900',
  violet: 'border-violet-300 bg-violet-50 text-violet-900',
}

const COLOR_NAME: Record<FeedbackLabelColor, string> = {
  gray: 'Grey',
  blue: 'Blue',
  green: 'Green',
  amber: 'Amber',
  red: 'Red',
  violet: 'Violet',
}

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

/** A label as a small badge; a button that filters the list when `onClick` is given. */
export function LabelChip({
  label,
  onClick,
  title,
}: {
  label: Pick<FeedbackLabel, 'name' | 'color'>
  onClick?: () => void
  title?: string
}) {
  const cls = `badge ${LABEL_CLASS[label.color] ?? LABEL_CLASS.gray}`
  if (!onClick) return <span className={cls}>{label.name}</span>
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${cls} hover:underline focus-visible:underline`}
    >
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
        className={`input text-sm ${compact ? 'w-36 py-0.5' : 'w-48 py-1'}`}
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
    <select
      aria-label={label}
      className="input w-auto py-1 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value as FeedbackLabelColor)}
    >
      {FEEDBACK_LABEL_COLORS.map((c) => (
        <option key={c} value={c}>
          {COLOR_NAME[c]}
        </option>
      ))}
    </select>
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
            className={`badge gap-1 ${
              on ? LABEL_CLASS[l.color] : 'border-line text-muted hover:text-ink border-dashed'
            }`}
          >
            {on ? <X className="h-3 w-3" aria-hidden="true" /> : null}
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
        className="input w-44 py-1 text-sm"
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
