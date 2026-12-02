/**
 * An author's affiliation, with suggestions from ROR as they type (modeled on
 * Zenodo). Picking one stores its ROR id; typing over it clears the id, and free text is still
 * allowed. A combobox in the ARIA pattern: arrows move through the list, Enter picks, Escape
 * closes. Typing a word for "no affiliation" ("none", "n/a") brings no suggestions, and a
 * yellow hint over the field's right edge, clear of its label and taking no space, says to
 * leave it blank instead.
 */
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiGet } from '~/lib/api-client'

export interface RorOrg {
  id: string
  name: string
  country: string | null
}

/** What people type for "no affiliation"; leaving the field blank is how to say it. */
const NO_AFFILIATION =
  /^(none|no|na|n\/a|n\.a\.?|nil|null|-+|no affiliation|not applicable|unaffiliated)$/i

export function meansNoAffiliation(value: string): boolean {
  return NO_AFFILIATION.test(value.trim())
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function AffiliationField({
  id,
  value,
  ror,
  disabled,
  onChange,
}: {
  id: string
  value: string
  ror: string | null | undefined
  disabled: boolean
  /** The text, and the ROR id when one was picked (null when typed). */
  onChange: (affiliation: string, ror: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const none = meansNoAffiliation(value)
  const q = useDebounced(none ? '' : value.trim(), 250)
  const { data } = useQuery({
    queryKey: ['ror', q.toLowerCase()],
    queryFn: () =>
      apiGet<{ organizations: RorOrg[] }>(`/api/submissions/ror?q=${encodeURIComponent(q)}`),
    enabled: open && !ror && q.length >= 3,
    staleTime: 60 * 60_000,
  })
  const orgs = open && !ror && q.length >= 3 ? (data?.organizations ?? []) : []
  const listId = `${id}-ror`

  const pick = (o: RorOrg) => {
    onChange(o.name, o.id)
    setOpen(false)
  }

  return (
    <div className="relative">
      {none && !disabled ? (
        <p
          role="status"
          className="border-caution-500 bg-caution-100 text-ink absolute right-0 bottom-full z-10 mb-1 rounded border px-2 py-0.5 text-xs font-medium shadow-sm"
        >
          Leave blank for no affiliation.
        </p>
      ) : null}
      <input
        id={id}
        className="input"
        value={value}
        placeholder="Institution"
        disabled={disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={orgs.length > 0}
        aria-controls={listId}
        aria-activedescendant={orgs.length ? `${listId}-${active}` : undefined}
        aria-describedby={ror ? `${id}-ror-note` : undefined}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value, null)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!orgs.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => (a + 1) % orgs.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => (a - 1 + orgs.length) % orgs.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(orgs[active]!)
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {orgs.length ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Institutions from ROR"
          className="border-line bg-surface absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border shadow-lg"
        >
          {orgs.map((o, i) => (
            <div
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? 'bg-brand-50' : ''}`}
              // mousedown, so the input's blur doesn't close the list before the pick
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="text-ink">{o.name}</span>
              {o.country ? <span className="text-muted"> · {o.country}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {ror ? (
        <p id={`${id}-ror-note`} className="hint text-muted flex items-center gap-1">
          <Check className="h-3 w-3" aria-hidden="true" /> Matched in{' '}
          <a className="link" href={ror} target="_blank" rel="noreferrer">
            ROR
          </a>
        </p>
      ) : null}
    </div>
  )
}
