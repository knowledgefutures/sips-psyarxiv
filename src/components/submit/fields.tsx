/**
 * Form fields for the submission editor. Each keeps its own draft value and saves on blur
 * when it changed, so typing never waits on the network and nothing is lost by moving on.
 */
import { Plus, TriangleAlert, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

import { isStableLink } from '~/shared/links'

export function TextField({
  label,
  value,
  onSave,
  hint,
  multiline = false,
  rows = 6,
  maxLength,
  disabled = false,
  placeholder,
  required = false,
}: {
  label: string
  value: string
  onSave: (v: string) => void
  hint?: ReactNode
  multiline?: boolean
  rows?: number
  maxLength?: number
  disabled?: boolean
  placeholder?: string
  required?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  // A fresh value from the server replaces the draft (adjusting state during render, not in
  // an effect, so there is no extra render with the stale value).
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setDraft(value)
  }
  const commit = () => {
    if (draft !== value) onSave(draft)
  }
  const common = {
    id,
    value: draft,
    disabled,
    placeholder,
    'aria-describedby': hint || maxLength ? `${id}-hint` : undefined,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: commit,
    className: 'input',
  }
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
        {required ? <RequiredMark /> : null}
      </label>
      {multiline ? <textarea rows={rows} {...common} /> : <input type="text" {...common} />}
      {hint || maxLength ? (
        <div id={`${id}-hint`} className="hint flex justify-between gap-4">
          <span>{hint}</span>
          {maxLength ? (
            <span className={draft.length > maxLength ? 'text-accent-700 font-semibold' : ''}>
              {draft.length.toLocaleString()} / {maxLength.toLocaleString()}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Radio choices with nothing preselected (crum M3/S10): the author has to pick. `value` null
 * means unanswered.
 */
export function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
  disabled = false,
  hint,
  required = true,
}: {
  legend: string
  value: T | null
  options: { value: T; label: string; description?: ReactNode }[]
  onChange: (v: T) => void
  disabled?: boolean
  hint?: ReactNode
  required?: boolean
}) {
  const name = useId()
  return (
    <fieldset>
      <legend className="label">
        {legend}
        {required ? <RequiredMark /> : null}
      </legend>
      {hint ? <p className="hint mb-2">{hint}</p> : null}
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((o) => {
          const checked = value === o.value
          return (
            <label
              key={o.value}
              className={`flex cursor-pointer items-start gap-2 rounded-[var(--radius-button)] border px-3 py-2 text-sm transition ${
                checked
                  ? 'border-brand-500 bg-brand-50'
                  : 'border-line bg-surface hover:border-brand-300'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(o.value)}
                className="mt-0.5 accent-[var(--brand)]"
              />
              <span>
                <span className="text-ink font-medium">{o.label}</span>
                {o.description ? (
                  <span className="text-muted block text-xs">{o.description}</span>
                ) : null}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function RequiredMark() {
  return (
    <span className="text-accent-600 ml-1" aria-hidden="true">
      *
    </span>
  )
}

/**
 * A list of URLs, saved as a whole when one is added or removed. A link typed and left in the
 * box is added on blur too, so Add is only needed for a second one (testers missed it).
 */
export function LinksField({
  label,
  links,
  onSave,
  disabled = false,
  placeholder = 'https://',
  required = false,
}: {
  label: string
  links: string[]
  onSave: (links: string[]) => void
  disabled?: boolean
  placeholder?: string
  required?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const add = () => {
    const v = draft.trim()
    if (!v) {
      setError(null)
      return
    }
    try {
      const u = new URL(v)
      if (!/^https?:$/.test(u.protocol)) throw new Error()
    } catch {
      setError('Enter a full link, starting with https://')
      return
    }
    setError(null)
    if (!links.includes(v)) onSave([...links, v])
    setDraft('')
  }
  return (
    <div className="mt-3">
      <label htmlFor={id} className="label">
        {label}
        {required ? <RequiredMark /> : null}
      </label>
      {links.length ? (
        <ul className="mb-2 space-y-1">
          {links.map((l) => (
            <li key={l} className="flex items-center gap-2 text-sm">
              <a href={l} className="link truncate" target="_blank" rel="noreferrer">
                {l}
              </a>
              {!disabled ? (
                <button
                  type="button"
                  onClick={() => onSave(links.filter((x) => x !== l))}
                  className="btn btn-ghost btn-sm"
                  aria-label={`Remove ${l}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!disabled ? (
        <div className="flex gap-2">
          <input
            id={id}
            className="input"
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-err` : undefined}
          />
          {/* mousedown keeps focus in the box, so blur doesn't add the link before the click */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={add}
            className="btn btn-secondary shrink-0 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" /> {links.length ? 'Add another' : 'Add'}
          </button>
        </div>
      ) : null}
      {error ? (
        <p id={`${id}-err`} role="alert" className="hint text-accent-700">
          {error}
        </p>
      ) : null}
      {!disabled && links.some((l) => !isStableLink(l)) ? (
        <p className="hint text-ink-soft flex items-start gap-1.5">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {links.filter((l) => !isStableLink(l)).length === 1
              ? 'One link is not a DOI or a repository such as OSF, Zenodo, or Dataverse.'
              : 'Some links are not DOIs or repositories such as OSF, Zenodo, or Dataverse.'}{' '}
            Pages elsewhere can move or disappear; a DOI keeps working. You can still submit.
          </span>
        </p>
      ) : null}
    </div>
  )
}

export function StepIntro({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5">
      <h2 className="text-2xl">{title}</h2>
      {children ? <p className="text-ink-soft mt-1 text-sm">{children}</p> : null}
    </div>
  )
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
