// One search for the Authors step: people on PsyArXiv and in ORCID's public registry, by name or iD.
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { apiGet } from '~/lib/api-client'
import { splitFullName } from '~/shared/names'
import { normalizeOrcid } from '~/shared/orcid'
import type { AuthorSuggestion, OrcidPerson } from '~/shared/submission'

/** A person picked in the search. An ORCID iD from here is never authenticated. */
export interface FoundAuthor {
  source: 'psyarxiv' | 'orcid'
  givenName: string | null
  /** Null when an ORCID record keeps its name private. */
  familyName: string | null
  orcid: string | null
  /** The catalog's current affiliation; ORCID's is read from the record once picked. */
  affiliation: string | null
  /** Institutions an ORCID record names, past or current, to tell namesakes apart. */
  institutions: string[]
  /** The full name the two names were split from, for the author to check. */
  split?: string | undefined
}

/** A catalog person: stored names when the catalog has them, else the split of the full name. */
export function fromCatalog(p: AuthorSuggestion): FoundAuthor {
  const stored = p.familyName?.trim()
  const s = stored ? null : splitFullName(p.name ?? '')
  return {
    source: 'psyarxiv',
    givenName: stored ? p.givenName?.trim() || null : (s?.givenName ?? null),
    familyName: stored || s?.familyName || null,
    orcid: p.orcid,
    affiliation: p.affiliation,
    institutions: [],
    ...(s?.guessed ? { split: p.name!.trim() } : {}),
  }
}

export function fromOrcid(p: OrcidPerson): FoundAuthor {
  return {
    source: 'orcid',
    givenName: p.givenName,
    familyName: p.familyName,
    orcid: p.orcid,
    affiliation: null,
    institutions: p.institutions,
  }
}

/** Catalog people first; an ORCID result already listed from the catalog lends it ORCID's names. */
export function mergeFound(catalog: FoundAuthor[], orcid: FoundAuthor[]): FoundAuthor[] {
  const byId = new Map(orcid.filter((o) => o.familyName).map((o) => [o.orcid, o]))
  const here = catalog.map((c) => {
    const o = c.split && c.orcid ? byId.get(c.orcid) : undefined
    return o ? { ...c, givenName: o.givenName, familyName: o.familyName, split: undefined } : c
  })
  const listed = new Set(here.map((c) => c.orcid).filter(Boolean))
  return [...here, ...orcid.filter((o) => !listed.has(o.orcid))]
}

export const foundName = (f: FoundAuthor) =>
  [f.givenName, f.familyName].filter(Boolean).join(' ') || 'Name not public'

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function FindAuthor({
  id,
  label,
  initial = '',
  className = 'card mt-4 p-4',
  onPick,
  onClose,
}: {
  id: string
  className?: string
  label: string
  initial?: string
  onPick: (f: FoundAuthor) => void
  onClose: () => void
}) {
  const [text, setText] = useState(initial)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const typed = text.trim()
  const term = useDebounced(typed, 300)
  const q = normalizeOrcid(term) ?? term
  const enabled = q.length >= 3
  const opts = { enabled, staleTime: 5 * 60_000, retry: false } as const
  const catalog = useQuery({
    ...opts,
    queryKey: ['find-author', 'psyarxiv', q.toLowerCase()],
    queryFn: () =>
      apiGet<{ people: AuthorSuggestion[] }>(`/api/submissions/people?q=${encodeURIComponent(q)}`),
  })
  const orcid = useQuery({
    ...opts,
    queryKey: ['find-author', 'orcid', q.toLowerCase()],
    queryFn: () =>
      apiGet<{ people: OrcidPerson[] }>(`/api/submissions/orcid?q=${encodeURIComponent(q)}`),
  })

  // Results show only for what is typed now, so a slow answer never shows for an old search.
  const current = enabled && typed === term
  const here = current ? (catalog.data?.people ?? []).map(fromCatalog) : []
  const there = current ? (orcid.data?.people ?? []).map(fromOrcid) : []
  const found = mergeFound(here, there)
  const nHere = found.filter((f) => f.source === 'psyarxiv').length
  const at = Math.min(active, Math.max(found.length - 1, 0))
  const listId = `${id}-results`
  const optionId = (i: number) => `${id}-option-${i}`

  const orcidDown = current && orcid.isError
  const counts = [
    !catalog.isPending && `${nHere} on PsyArXiv`,
    !orcid.isPending && !orcidDown && `${found.length - nHere} in ORCID`,
  ].filter(Boolean)
  const waiting = [catalog.isPending && 'PsyArXiv', orcid.isPending && 'ORCID'].filter(Boolean)
  const status = !current
    ? typed.length && typed.length < 3
      ? 'Type at least three letters.'
      : ''
    : [
        counts.length ? `Found ${counts.join(' and ')}.` : '',
        waiting.length ? `Searching ${waiting.join(' and ')}…` : '',
        orcidDown ? 'ORCID is not answering, so type the author in instead.' : '',
      ]
        .filter(Boolean)
        .join(' ')

  const pick = (f: FoundAuthor) => {
    onPick(f)
    setText('')
  }

  const option = (f: FoundAuthor, i: number) => (
    <div
      key={`${f.source}-${f.orcid ?? ''}-${i}`}
      id={optionId(i)}
      role="option"
      aria-selected={i === at}
      tabIndex={-1}
      className={`cursor-pointer rounded px-2 py-2 text-sm ${i === at ? 'bg-brand-50' : ''}`}
      // mousedown, so the input keeps focus through the pick
      onMouseDown={(e) => {
        e.preventDefault()
        pick(f)
      }}
      onMouseEnter={() => setActive(i)}
    >
      <span className="text-ink font-medium">{foundName(f)}</span>
      {f.orcid ? <span className="text-muted ml-2 font-mono text-xs">{f.orcid}</span> : null}
      {f.affiliation || f.institutions.length ? (
        <span className="text-muted block truncate text-xs">
          {f.affiliation ?? f.institutions.join(' · ')}
        </span>
      ) : null}
    </div>
  )

  return (
    <div className={className}>
      <div className="flex items-start gap-2">
        <label htmlFor={id} className="label">
          {label}
        </label>
        <button
          type="button"
          className="btn btn-ghost btn-sm ml-auto"
          onClick={onClose}
          aria-label="Close the search"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <p id={`${id}-hint`} className="hint mb-2">
        Search PsyArXiv authors and ORCID by name, or paste an ORCID iD. Choosing someone fills in
        their name, ORCID iD, and affiliation; email addresses aren't shown, so add them after.
      </p>
      <input
        ref={input}
        id={id}
        className="input"
        type="search"
        value={text}
        placeholder="Name or ORCID iD"
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={found.length > 0}
        aria-controls={listId}
        aria-activedescendant={found.length ? optionId(at) : undefined}
        aria-describedby={`${id}-hint ${id}-status`}
        onChange={(e) => {
          setText(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          } else if (!found.length) {
            return
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((at + 1) % found.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((at - 1 + found.length) % found.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(found[at]!)
          }
        }}
      />
      <p
        id={`${id}-status`}
        className={`hint ${orcidDown ? 'text-accent-700' : 'text-muted'}`}
        role="status"
        aria-live="polite"
      >
        {status}
      </p>
      <div
        id={listId}
        role="listbox"
        aria-label="People found"
        className="mt-1 max-h-80 overflow-auto"
      >
        {nHere ? (
          <div role="group" aria-label="On PsyArXiv">
            <div aria-hidden="true" className="text-muted px-2 pt-2 text-xs font-semibold">
              On PsyArXiv
            </div>
            {found.slice(0, nHere).map(option)}
          </div>
        ) : null}
        {found.length > nHere ? (
          <div role="group" aria-label="In ORCID">
            <div aria-hidden="true" className="text-muted px-2 pt-2 text-xs font-semibold">
              In ORCID
            </div>
            {found.slice(nHere).map((f, i) => option(f, nHere + i))}
          </div>
        ) : null}
      </div>
      {current && !found.length && !catalog.isPending && !orcid.isPending ? (
        <p className="text-muted mt-2 text-sm">
          {orcidDown ? 'No one found on PsyArXiv.' : 'No one found on PsyArXiv or in ORCID.'}
        </p>
      ) : null}
    </div>
  )
}
