/**
 * Step 3: the author list, in order (crum S11). Saved as you go, like the other steps: a list
 * that had to be saved with a button was lost when the author moved on without it (beta
 * feedback #77). Reorder by dragging, by position number, or with the arrow buttons (the
 * keyboard route); insert anywhere; select several to remove; paste a long list; or find people
 * already in the catalog. An ORCID iD fills in the name and affiliation when they are blank.
 * Affiliations suggest institutions from ROR as they are typed, and pasted or ORCID-filled ones
 * are matched to ROR where ROR is confident (beta feedback #39).
 */
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, Trash2, Users } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'

import { Notice } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { normalizeOrcid } from '~/shared/orcid'
import type { AuthorSuggestion, SubmissionAuthor, SubmissionDetail } from '~/shared/submission'

import { AffiliationField, type RorOrg } from './AffiliationField'
import { StepIntro } from './fields'

const blank = (): SubmissionAuthor => ({ name: '', email: '', orcid: '', affiliation: '' })

/** "Name, email, ORCID, affiliation" per line; commas or tabs; header row ignored. */
export function parseAuthorLines(text: string): SubmissionAuthor[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => (line.includes('\t') ? line.split('\t') : splitCsv(line)).map((c) => c.trim()))
    .filter((cells) => !/^name$/i.test(cells[0] ?? ''))
    .map((cells) => {
      const [name = '', ...rest] = cells
      const email = rest.find((c) => /@/.test(c)) ?? ''
      const orcid = rest.map((c) => normalizeOrcid(c)).find(Boolean) ?? ''
      // An affiliation often has commas of its own ("Dept. of Psychology, University of X"):
      // whatever is left after the email and ORCID is the affiliation.
      const affiliation = rest.filter((c) => c && c !== email && !normalizeOrcid(c)).join(', ')
      return { name, email, orcid, affiliation }
    })
    .filter((a) => a.name)
}

function splitCsv(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const filled = (v: string | null | undefined) => !!v?.trim()
export const isBlankAuthor = (a: SubmissionAuthor) =>
  !filled(a.name) && !filled(a.email) && !filled(a.orcid) && !filled(a.affiliation)
export const emailBad = (v: string | null | undefined) => filled(v) && !EMAIL.test(v!.trim())
export const orcidBad = (v: string | null | undefined) => filled(v) && !normalizeOrcid(v!)

/**
 * What stops the list from saving, one line per author. Empty rows are dropped when saving, so
 * they are not problems; a missing email is not either, since the Review step asks for it and a
 * draft can be saved without one.
 */
export function authorProblems(list: SubmissionAuthor[]): string[] {
  const out: string[] = []
  list.forEach((a, i) => {
    if (isBlankAuthor(a)) return
    const what = [
      !filled(a.name) && 'a name',
      emailBad(a.email) && 'a valid email address',
      orcidBad(a.orcid) && 'a valid ORCID iD',
    ].filter(Boolean)
    if (what.length) out.push(`Author ${i + 1} needs ${what.join(' and ')}.`)
  })
  if (list.every(isBlankAuthor)) out.push('List at least one author.')
  return out
}

/** Moves the item at `from` so it ends up at index `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item!)
  return next
}

interface Row {
  /** A stable key, so inputs keep focus and drag works while rows move. */
  k: number
  a: SubmissionAuthor
  /** A note under the ORCID field after a lookup. */
  note?: string | undefined
}

let nextKey = 1
const toRows = (list: SubmissionAuthor[]): Row[] => list.map((a) => ({ k: nextKey++, a }))
const draftKey = (id: string) => `psyarxiv:authors-draft:${id}`

function readDraft(id: string): SubmissionAuthor[] | null {
  try {
    const raw = localStorage.getItem(draftKey(id))
    return raw ? (JSON.parse(raw) as SubmissionAuthor[]) : null
  } catch {
    return null
  }
}
function writeDraft(id: string, list: SubmissionAuthor[] | null) {
  try {
    if (list) localStorage.setItem(draftKey(id), JSON.stringify(list))
    else localStorage.removeItem(draftKey(id))
  } catch {
    // Not kept; the list still saves once it is valid.
  }
}

export function AuthorsStep({
  sub,
  editable,
  save,
  saving,
  error,
  onUnsavedChange,
}: {
  sub: SubmissionDetail
  editable: boolean
  save: (list: SubmissionAuthor[]) => Promise<unknown>
  saving: boolean
  error: string | null
  /** Tells the editor's "All changes saved" line when the list has changes it can't save yet. */
  onUnsavedChange?: (unsaved: boolean) => void
}) {
  // A list left with problems last time is kept in this browser and comes back here.
  const [restored] = useState(() => (editable ? readDraft(sub.id) : null))
  const [rows, setRows] = useState<Row[]>(() => toRows(restored ?? sub.authors))
  const [dirty, setDirty] = useState(!!restored)
  const [seen, setSeen] = useState(sub.authors)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulk, setBulk] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  /** The gap a dragged card would land in: 0 is above the first card, n below the last. */
  const [dragOver, setDragOver] = useState<number | null>(null)
  const edits = useRef(0)

  // A fresh list from the server replaces ours only when we have nothing unsaved.
  if (sub.authors !== seen) {
    setSeen(sub.authors)
    // The same number of authors keeps each card's key, so the field being typed in keeps its
    // focus (and the affiliation its ROR suggestions) when a save comes back.
    if (!dirty)
      setRows((cur) =>
        cur.length === sub.authors.length
          ? cur.map((r, i) => ({ ...r, a: sub.authors[i]! }))
          : toRows(sub.authors),
      )
  }

  const list = rows.map((r) => r.a)
  const problems = authorProblems(list)
  const toSave = list.filter((a) => !isBlankAuthor(a))
  const unsaved = dirty && problems.length > 0

  const update = (next: Row[]) => {
    edits.current++
    setRows(next)
    setDirty(true)
  }
  const edit = (k: number, field: keyof SubmissionAuthor, v: string) =>
    update(
      rows.map((r) =>
        r.k === k
          ? { ...r, a: { ...r.a, [field]: v }, note: field === 'orcid' ? undefined : r.note }
          : r,
      ),
    )
  const setAffiliation = (k: number, affiliation: string, ror: string | null) =>
    update(
      rows.map((r) => (r.k === k ? { ...r, a: { ...r.a, affiliation, affiliationRor: ror } } : r)),
    )

  // Pasted and ORCID-filled affiliations get their ROR id where ROR is confident of the match;
  // the text stays as the author gave it (#39).
  const matchAffiliations = async (targets: { k: number; affiliation: string | null }[]) => {
    const unique = [
      ...new Set(targets.map((t) => (t.affiliation ?? '').trim()).filter((a) => a.length >= 3)),
    ].slice(0, 100)
    const found = new Map<string, RorOrg>()
    for (const a of unique) {
      try {
        const r = await apiGet<{ organization: RorOrg | null }>(
          `/api/submissions/ror/match?affiliation=${encodeURIComponent(a)}`,
        )
        if (r.organization) found.set(a, r.organization)
      } catch {
        // No match is fine: the affiliation stays as text.
      }
    }
    if (!found.size) return
    const keys = new Set(targets.map((t) => t.k))
    edits.current++
    setRows((cur) =>
      cur.map((r) => {
        const o = keys.has(r.k) && !r.a.affiliationRor && found.get((r.a.affiliation ?? '').trim())
        return o ? { ...r, a: { ...r.a, affiliationRor: o.id } } : r
      }),
    )
    setDirty(true)
  }
  const move = (from: number, to: number) => update(moveItem(rows, from, to))
  const insertAt = (i: number, authors: SubmissionAuthor[]) => {
    const added = toRows(authors)
    update([...rows.slice(0, i), ...added, ...rows.slice(i)])
    return added
  }
  const focusField = (k: number, field: string) =>
    requestAnimationFrame(() => document.getElementById(`author-${k}-${field}`)?.focus())

  // Save a valid list shortly after the last change.
  const flush = () => {
    const at = edits.current
    writeDraft(sub.id, null)
    save(toSave).then(
      () => {
        if (edits.current === at) setDirty(false)
      },
      () => {},
    )
  }
  useEffect(() => {
    if (!editable || !dirty || saving || problems.length) return
    const t = setTimeout(flush, 800)
    return () => clearTimeout(t)
  })

  // A list with problems is kept in this browser, so moving to another step doesn't lose it.
  useEffect(() => {
    if (editable && unsaved) writeDraft(sub.id, list)
  })
  useEffect(() => onUnsavedChange?.(unsaved), [unsaved, onUnsavedChange])

  // Leaving the step saves what is waiting rather than dropping it.
  const latest = useRef({ dirty, ok: !problems.length, toSave, save })
  useEffect(() => {
    latest.current = { dirty, ok: !problems.length, toSave, save }
  })
  useEffect(
    () => () => {
      const l = latest.current
      if (l.dirty && l.ok) void l.save(l.toSave).catch(() => {})
    },
    [],
  )
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // An ORCID iD fills in a blank name and affiliation from the public record.
  const lookUpOrcid = async (k: number) => {
    const row = rows.find((r) => r.k === k)
    const id = row && normalizeOrcid(row.a.orcid ?? '')
    if (!row || !id || (filled(row.a.name) && filled(row.a.affiliation))) return
    let rec: AuthorSuggestion
    try {
      rec = await apiGet<AuthorSuggestion>(`/api/submissions/orcid/${id}`)
    } catch {
      return
    }
    setRows((cur) =>
      cur.map((r) => {
        if (r.k !== k || normalizeOrcid(r.a.orcid ?? '') !== id) return r
        const name = filled(r.a.name) ? r.a.name : (rec.name ?? r.a.name)
        const affiliation = filled(r.a.affiliation)
          ? r.a.affiliation
          : (rec.affiliation ?? r.a.affiliation)
        const changed = name !== r.a.name || affiliation !== r.a.affiliation
        if (!changed) return r
        edits.current++
        return { ...r, a: { ...r.a, name, affiliation }, note: 'Filled in from ORCID.' }
      }),
    )
    setDirty(true)
    if (!filled(row.a.affiliation) && rec.affiliation)
      void matchAffiliations([{ k, affiliation: rec.affiliation }])
  }

  // Drag and drop, by the grip on each card.
  const onDragStart = (i: number) => (e: DragEvent) => {
    setDragFrom(i)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(i))
    const card = (e.currentTarget as HTMLElement).closest('li')
    if (card) e.dataTransfer.setDragImage(card, 24, 24)
  }
  const onDragOver = (i: number) => (e: DragEvent) => {
    if (dragFrom == null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const gap = e.clientY > box.top + box.height / 2 ? i + 1 : i
    if (dragOver !== gap) setDragOver(gap)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    if (dragFrom != null && dragOver != null) {
      move(dragFrom, dragFrom < dragOver ? dragOver - 1 : dragOver)
    }
    setDragFrom(null)
    setDragOver(null)
  }
  const endDrag = () => {
    setDragFrom(null)
    setDragOver(null)
  }

  const allSelected = rows.length > 0 && selected.size === rows.length
  const toggle = (k: number) => {
    const next = new Set(selected)
    if (next.has(k)) next.delete(k)
    else next.add(k)
    setSelected(next)
  }
  const removeSelected = () => {
    update(rows.filter((r) => !selected.has(r.k)))
    setSelected(new Set())
  }

  const preview = bulk ? parseAuthorLines(bulk) : []

  return (
    <div>
      <StepIntro title="Authors">
        List all authors in the same order as on the manuscript. Each author needs an email address:
        authors are notified of the submission and of each decision on it.
      </StepIntro>

      {sub.missing.some((m) => m.key === 'orcid') ? (
        <Notice
          tone="warning"
          title="Your ORCID iD is required"
          className="mb-4"
          action={
            <Link
              to={`/account?return=${encodeURIComponent(location.pathname + location.search)}`}
              className="btn btn-secondary btn-sm"
            >
              Add it to your account
            </Link>
          }
        >
          The submitting author must have an ORCID iD on their account before the submission can be
          sent to the moderators.
        </Notice>
      ) : null}

      {restored && dirty ? (
        <Notice
          tone="warning"
          title="These changes are not saved yet"
          className="mb-4"
          action={
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                writeDraft(sub.id, null)
                setRows(toRows(sub.authors))
                setDirty(false)
              }}
            >
              Discard them
            </button>
          }
        >
          You left this step with changes that could not be saved. They save as soon as the problems
          below are fixed.
        </Notice>
      ) : null}

      {editable && rows.length > 1 ? (
        <div className="text-muted mb-3 flex min-h-9 flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.k)))}
            />
            Select all
          </label>
          {selected.size ? (
            <>
              <span aria-live="polite">{selected.size} selected</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={removeSelected}
                disabled={allSelected}
                title={allSelected ? 'Keep at least one author' : undefined}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove selected
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </button>
            </>
          ) : (
            <span>Drag a card by its handle, or type a position, to reorder.</span>
          )}
        </div>
      ) : null}

      <ol className="space-y-3">
        {rows.map((r, i) => {
          const a = r.a
          const n = i + 1
          return (
            // Dragging is the mouse route; the arrow buttons and position box are the keyboard one.
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
            <li
              key={r.k}
              className={`card p-4 ${dragFrom === i ? 'opacity-50' : ''} ${
                dragFrom == null || dragOver == null
                  ? ''
                  : dragOver === i
                    ? 'border-t-brand-600 border-t-4'
                    : dragOver === rows.length && i === rows.length - 1
                      ? 'border-b-brand-600 border-b-4'
                      : ''
              }`}
              onDragOver={editable ? onDragOver(i) : undefined}
              onDrop={editable ? onDrop : undefined}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {editable ? (
                  <>
                    <span
                      draggable
                      onDragStart={onDragStart(i)}
                      onDragEnd={endDrag}
                      className="text-muted hover:text-ink cursor-grab active:cursor-grabbing"
                      title="Drag to reorder"
                      aria-hidden="true"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <input
                      type="checkbox"
                      checked={selected.has(r.k)}
                      onChange={() => toggle(r.k)}
                      aria-label={`Select author ${n}`}
                    />
                  </>
                ) : null}
                <span className="text-ink text-sm font-semibold">Author {n}</span>
                {a.userId ? (
                  <span className="badge border-brand-200 bg-brand-50 text-brand-700">You</span>
                ) : null}
                {editable ? (
                  <div className="ml-auto flex flex-wrap items-center gap-1">
                    <PositionInput
                      key={`${r.k}-${n}`}
                      n={n}
                      max={rows.length}
                      onMove={(to) => move(i, to - 1)}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => move(i, i - 1)}
                      disabled={i === 0}
                      aria-label={`Move author ${n} up`}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => move(i, i + 1)}
                      disabled={i === rows.length - 1}
                      aria-label={`Move author ${n} down`}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => focusField(insertAt(i, [blank()])[0]!.k, 'name')}
                      aria-label={`Insert an author above author ${n}`}
                      title="Insert an author above"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => update(rows.filter((x) => x.k !== r.k))}
                      disabled={rows.length === 1}
                      aria-label={`Remove author ${n}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['name', 'Full name', 'As it appears in the manuscript'],
                    ['email', 'Email', 'For notifications'],
                    ['orcid', 'ORCID iD', '0000-0000-0000-0000'],
                    ['affiliation', 'Affiliation', 'Institution'],
                  ] as const
                ).map(([field, label, ph]) => {
                  const id = `author-${r.k}-${field}`
                  const started = !isBlankAuthor(a)
                  const message =
                    field === 'orcid' && orcidBad(a.orcid)
                      ? 'This ORCID iD is not valid.'
                      : field === 'email' && emailBad(a.email)
                        ? 'This email address is not valid.'
                        : field === 'email' && started && !filled(a.email)
                          ? 'Needed before you submit.'
                          : field === 'name' && started && !filled(a.name)
                            ? 'Each author needs a name.'
                            : field === 'orcid' && r.note
                              ? r.note
                              : null
                  const bad = !!message && message !== r.note
                  return (
                    <div key={field}>
                      <label htmlFor={id} className="label text-xs">
                        {label}
                        {field === 'name' || field === 'email' ? (
                          <span className="text-accent-600 ml-1" aria-hidden="true">
                            *
                          </span>
                        ) : null}
                      </label>
                      {field === 'affiliation' ? (
                        <AffiliationField
                          id={id}
                          value={a.affiliation ?? ''}
                          ror={a.affiliationRor}
                          disabled={!editable}
                          onChange={(text, ror) => setAffiliation(r.k, text, ror)}
                        />
                      ) : (
                        <input
                          id={id}
                          className="input"
                          type={field === 'email' ? 'email' : 'text'}
                          value={a[field] ?? ''}
                          placeholder={ph}
                          disabled={!editable}
                          required={field === 'name' || field === 'email'}
                          aria-invalid={bad}
                          aria-describedby={message ? `${id}-hint` : undefined}
                          onChange={(e) => edit(r.k, field, e.target.value)}
                          onBlur={field === 'orcid' ? () => void lookUpOrcid(r.k) : undefined}
                        />
                      )}
                      {message ? (
                        <p
                          id={`${id}-hint`}
                          className={`hint ${bad ? 'text-accent-700' : 'text-muted'}`}
                        >
                          {message}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ol>

      {editable ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => focusField(insertAt(rows.length, [blank()])[0]!.k, 'name')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add an author
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={finding}
            onClick={() => {
              setFinding(!finding)
              setBulk(null)
            }}
          >
            <Search className="h-4 w-4" aria-hidden="true" /> Find on PsyArXiv
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={bulk != null}
            onClick={() => {
              setBulk(bulk == null ? '' : null)
              setFinding(false)
            }}
          >
            <Users className="h-4 w-4" aria-hidden="true" /> Paste a list
          </button>
          <span className="text-muted ml-auto text-sm" role="status" aria-live="polite">
            {saving
              ? 'Saving…'
              : unsaved || (dirty && error)
                ? 'Not saved yet'
                : dirty
                  ? 'Saving soon…'
                  : 'Saved'}
          </span>
        </div>
      ) : null}

      {editable && dirty && problems.length ? (
        <div role="alert" className="text-accent-700 mt-2 text-sm">
          <p className="font-medium">The list saves once these are fixed:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-accent-700 mt-2 text-sm">
          {error}
        </p>
      ) : null}

      {finding ? (
        <FindPerson
          onPick={(p) => {
            const keep = rows.filter((r) => !isBlankAuthor(r.a))
            const added = toRows([
              {
                name: p.name ?? '',
                email: '',
                orcid: p.orcid ?? '',
                affiliation: p.affiliation ?? '',
              },
            ])
            update([...keep, ...added])
            focusField(added[0]!.k, 'email')
          }}
        />
      ) : null}

      {bulk != null ? (
        <div className="card mt-4 p-4">
          <label htmlFor="bulk-authors" className="label">
            Paste authors, one per line
          </label>
          <p className="hint mb-2">
            Name, email, ORCID, and affiliation, separated by commas or tabs (rows copied from a
            spreadsheet also work). Name and email are required; ORCID and affiliation are optional.
          </p>
          <textarea
            id="bulk-authors"
            rows={6}
            className="input font-mono text-sm"
            value={bulk}
            placeholder={
              'Jane Smith, jane@uni.edu, 0000-0002-1825-0097, University of Somewhere\nRaj Patel, raj@inst.org'
            }
            onChange={(e) => setBulk(e.target.value)}
          />
          {preview.length ? (
            <div className="mt-3">
              <div className="text-ink text-sm font-medium">
                {preview.length} author{preview.length === 1 ? '' : 's'} to add
              </div>
              <table className="mt-2 w-full text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Name</th>
                    <th className="py-1 pr-2 font-medium">Email</th>
                    <th className="py-1 pr-2 font-medium">ORCID</th>
                    <th className="py-1 font-medium">Affiliation</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 50).map((a, i) => (
                    <tr key={i} className="border-line border-t">
                      <td className="py-1 pr-2">{a.name}</td>
                      <td className={`py-1 pr-2 ${emailBad(a.email) ? 'text-accent-700' : ''}`}>
                        {a.email || '–'}
                      </td>
                      <td className="py-1 pr-2">{a.orcid || '–'}</td>
                      <td className="py-1">{a.affiliation || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const keep = rows.filter((r) => !isBlankAuthor(r.a))
                    const added = toRows(preview)
                    update([...keep, ...added])
                    setBulk(null)
                    void matchAffiliations(
                      added.map((r) => ({ k: r.k, affiliation: r.a.affiliation })),
                    )
                  }}
                >
                  Add to the list
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setBulk(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** The author's position as a number to type, for moving more than one place at a time. */
function PositionInput({
  n,
  max,
  onMove,
}: {
  n: number
  max: number
  onMove: (to: number) => void
}) {
  const [v, setV] = useState(String(n))
  const commit = () => {
    const to = Math.round(Number(v))
    if (Number.isFinite(to) && to >= 1 && to <= max && to !== n) onMove(to)
    else setV(String(n))
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={max}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        }
      }}
      className="input h-8 w-16 px-2 py-0 text-sm"
      aria-label={`Position of author ${n} (1 to ${max})`}
      title="Position"
    />
  )
}

/** Search the catalog's people by name or ORCID iD and add one as an author. */
function FindPerson({ onPick }: { onPick: (p: AuthorSuggestion) => void }) {
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ term: string; people: AuthorSuggestion[] } | null>(null)
  const term = q.trim()
  // Results show only for what is typed now, so a slow answer never shows for an old search.
  const results = term.length >= 3 && found?.term === term ? found.people : null
  useEffect(() => {
    if (term.length < 3) return
    let live = true
    const t = setTimeout(() => {
      apiGet<{ people: AuthorSuggestion[] }>(
        `/api/submissions/people?q=${encodeURIComponent(term)}`,
      ).then(
        (r) => live && setFound({ term, people: r.people }),
        () => live && setFound({ term, people: [] }),
      )
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [term])
  return (
    <div className="card mt-4 p-4">
      <label htmlFor="find-author" className="label">
        Find an author on PsyArXiv
      </label>
      <p className="hint mb-2">
        Search people who are authors of PsyArXiv preprints, by name or ORCID iD. Their email
        address isn't stored, so add it after choosing them.
      </p>
      <input
        id="find-author"
        className="input"
        type="search"
        value={q}
        placeholder="Name or ORCID iD"
        onChange={(e) => setQ(e.target.value)}
        aria-describedby="find-author-status"
      />
      <p id="find-author-status" className="sr-only" aria-live="polite">
        {results == null ? '' : `${results.length} found`}
      </p>
      {results?.length ? (
        <ul className="divide-line mt-2 divide-y">
          {results.map((p, i) => (
            <li key={`${p.name}-${p.orcid}-${i}`}>
              <button
                type="button"
                className="hover:bg-brand-50 w-full rounded px-2 py-2 text-left text-sm"
                onClick={() => {
                  onPick(p)
                  setQ('')
                }}
              >
                <span className="text-ink font-medium">{p.name}</span>
                <span className="text-muted">
                  {[p.orcid, p.affiliation].filter(Boolean).length
                    ? ` · ${[p.orcid, p.affiliation].filter(Boolean).join(' · ')}`
                    : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : results ? (
        <p className="text-muted mt-2 text-sm">No one found. Add them with Add an author.</p>
      ) : null}
    </div>
  )
}
