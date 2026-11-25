/**
 * Supplementary material as typed links (beta feedback #159): with OSF Projects gone, authors
 * link to wherever it lives and say what each link is. Optional; saved as the list changes.
 */
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'

import {
  MAX_SUPPLEMENTS,
  SUPPLEMENT_LABELS,
  type SupplementLabel,
  type SupplementLink,
} from '~/shared/supplements'

export function SupplementsField({
  links,
  onSave,
  disabled = false,
}: {
  links: SupplementLink[]
  onSave: (links: SupplementLink[]) => void
  disabled?: boolean
}) {
  const id = useId()
  const [label, setLabel] = useState<SupplementLabel>('Appendix')
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)

  const add = () => {
    const v = url.trim()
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
    if (!links.some((l) => l.url === v && l.label === label)) onSave([...links, { label, url: v }])
    setUrl('')
  }

  return (
    <fieldset>
      <legend className="text-ink font-semibold">Supplementary material (optional)</legend>
      <p className="hint mt-1">
        Link to anything else that goes with the manuscript, such as an appendix, extra tables, or
        figures, wherever it is shared (OSF, Zenodo, GitHub, …). Data, preregistration, and
        materials or code have their own questions above.
      </p>
      {links.length ? (
        <ul className="mt-2 mb-2 space-y-1">
          {links.map((l) => (
            <li key={`${l.label}-${l.url}`} className="flex items-center gap-2 text-sm">
              <span className="text-ink-soft shrink-0">{l.label}:</span>
              <a href={l.url} className="link truncate" target="_blank" rel="noreferrer">
                {l.url}
              </a>
              {!disabled ? (
                <button
                  type="button"
                  onClick={() => onSave(links.filter((x) => x !== l))}
                  className="btn btn-ghost btn-sm"
                  aria-label={`Remove ${l.label}: ${l.url}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!disabled && links.length < MAX_SUPPLEMENTS ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <label htmlFor={`${id}-label`} className="sr-only">
            What the link is
          </label>
          <select
            id={`${id}-label`}
            className="input w-auto"
            value={label}
            onChange={(e) => setLabel(e.target.value as SupplementLabel)}
          >
            {SUPPLEMENT_LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-url`} className="sr-only">
            Link
          </label>
          <input
            id={`${id}-url`}
            className="input min-w-0 flex-1 basis-60"
            value={url}
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-err` : undefined}
          />
          <button type="button" onClick={add} className="btn btn-secondary shrink-0">
            <Plus className="h-4 w-4" aria-hidden="true" /> Add
          </button>
        </div>
      ) : null}
      {error ? (
        <p id={`${id}-err`} className="hint text-accent-700">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
