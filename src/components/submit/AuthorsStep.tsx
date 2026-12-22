/**
 * Step 3: the author list, in order. Saved as you go, like the other steps: a list
 * that had to be saved with a button was lost when the author moved on without it.
 * Reorder by dragging, by position number, or with the arrow buttons (the
 * keyboard route); insert anywhere; select several to remove; paste a long list; or find people
 * already in the catalog or in ORCID's registry. ORCID iDs are not typed: each comes from that
 * author's own account, once they sign in and connect ORCID.
 * Affiliations suggest institutions from ROR as they are typed, and pasted or ORCID-filled ones
 * are matched to ROR where ROR is confident.
 */
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, Trash2, Users } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'

import { Notice } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { connectUrl, useAppContext } from '~/lib/context'
import { joinName, splitFullName } from '~/shared/names'
import { normalizeOrcid } from '~/shared/orcid'
import {
  correspondingIndex,
  type AuthorSuggestion,
  type SubmissionAuthor,
  type SubmissionDetail,
} from '~/shared/submission'

import { AffiliationField, type RorOrg } from './AffiliationField'
import { StepIntro } from './fields'
import { FindAuthor, type FoundAuthor } from './FindAuthor'

const blank = (): SubmissionAuthor => ({
  name: '',
  givenName: '',
  familyName: '',
  email: '',
  orcid: '',
  affiliation: '',
})

/**
 * "Name, email, affiliation" per line; commas or tabs; header row ignored. An ORCID iD in a line
 * is dropped, since iDs come from authors' own accounts.
 */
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
      // An affiliation often has commas of its own ("Dept. of Psychology, University of X"):
      // whatever is left after the email and any ORCID iD is the affiliation.
      const affiliation = rest.filter((c) => c && c !== email && !normalizeOrcid(c)).join(', ')
      return { name, email, orcid: null, affiliation }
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

/** A pasted line's name as given and family names; a guessed split keeps the name it came from. */
export function fromFullName(a: SubmissionAuthor): SubmissionAuthor {
  if (a.familyName?.trim()) return a
  const s = splitFullName(a.name)
  return {
    ...a,
    givenName: s?.givenName ?? '',
    familyName: s?.familyName ?? '',
    splitFrom: s?.guessed ? a.name.trim() : null,
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const filled = (v: string | null | undefined) => !!v?.trim()
/** An entry tied to an account is never blank, even while its names are being retyped. */
export const isBlankAuthor = (a: SubmissionAuthor) =>
  !a.userId &&
  !filled(a.givenName) &&
  !filled(a.familyName) &&
  !filled(a.email) &&
  !filled(a.affiliation)
export const emailBad = (v: string | null | undefined) => filled(v) && !EMAIL.test(v!.trim())

/**
 * What stops the list from saving, one line per author. Empty rows are dropped when saving, so
 * they are not problems; a missing email is not either, since the Review step asks for it and a
 * draft can be saved without one (every author needs one to submit).
 */
export function authorProblems(list: SubmissionAuthor[]): string[] {
  const out: string[] = []
  list.forEach((a, i) => {
    if (isBlankAuthor(a)) return
    const what = [
      !filled(a.familyName) && 'a family name',
      emailBad(a.email) && 'a valid email address',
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

/** Whether a person picked in the search brings an affiliation other than the row's. */
export const newAffiliation = (f: FoundAuthor, a: SubmissionAuthor) =>
  !!f.affiliation && f.affiliation.trim() !== (a.affiliation ?? '').trim()

/**
 * A person picked in the search: their names and affiliation; the email stays the row's, and the
 * iD is not taken. A different affiliation drops the ROR id, which named the old text.
 */
export const foundFields = (f: FoundAuthor, a: SubmissionAuthor): SubmissionAuthor => ({
  ...a,
  ...(f.familyName ? { givenName: f.givenName ?? '', familyName: f.familyName } : {}),
  ...(newAffiliation(f, a) ? { affiliation: f.affiliation, affiliationRor: null } : {}),
})

interface Row {
  /** A stable key, so inputs keep focus and drag works while rows move. */
  k: number
  a: SubmissionAuthor
  /** A note under the family name after a search fills the row. */
  note?: string | undefined
  /** The full name the two names were split from, until the author edits them. */
  split?: string | undefined
}

let nextKey = 1
const toRows = (list: SubmissionAuthor[]): Row[] =>
  list.map(fromFullName).map((a) => ({ k: nextKey++, a, split: a.splitFrom || undefined }))
const splitNote = (from: string) => `Split from “${from}”. Check where the family name starts.`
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
  /** Where the search is open: `new` adds an author, a row key fills that row. */
  const [finding, setFinding] = useState<'new' | number | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  /** The gap a dragged card would land in: 0 is above the first card, n below the last. */
  const [dragOver, setDragOver] = useState<number | null>(null)
  const edits = useRef(0)

  // A fresh list from the server replaces ours only when we have nothing unsaved.
  if (sub.authors !== seen) {
    setSeen(sub.authors)
    // The same number of authors keeps each card's key and notes, so the field being typed in
    // keeps its focus (and the affiliation its ROR suggestions) when a save comes back.
    if (!dirty)
      setRows((cur) =>
        cur.length === sub.authors.length
          ? cur.map((r, i) => ({ ...r, a: sub.authors[i]! }))
          : toRows(sub.authors),
      )
  }

  const ctx = useAppContext().data
  const me = ctx?.user?.id ?? null
  const list = rows.map((r) => r.a)
  const problems = authorProblems(list)
  const corresponding = correspondingIndex(list)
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
          ? {
              ...r,
              a: { ...r.a, [field]: v },
              note: field === 'givenName' || field === 'familyName' ? undefined : r.note,
              split: field === 'givenName' || field === 'familyName' ? undefined : r.split,
            }
          : r,
      ),
    )
  /** One corresponding author: marking one unmarks the rest. */
  const setCorresponding = (k: number) =>
    update(rows.map((r) => ({ ...r, a: { ...r.a, corresponding: r.k === k } })))
  const setAffiliation = (k: number, affiliation: string, ror: string | null) =>
    update(
      rows.map((r) => (r.k === k ? { ...r, a: { ...r.a, affiliation, affiliationRor: ror } } : r)),
    )

  // Pasted and ORCID-filled affiliations get their ROR id where ROR is confident of the match;
  // the text stays as the author gave it.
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

  const note = (f: FoundAuthor) =>
    f.source === 'orcid' ? 'Filled in from ORCID.' : 'Filled in from PsyArXiv.'
  // ORCID's search names past and present institutions; the record says which is current.
  const fillAffiliation = async (k: number, orcid: string, before: string | null) => {
    let rec: AuthorSuggestion
    try {
      rec = await apiGet<AuthorSuggestion>(`/api/submissions/orcid/${orcid}`)
    } catch {
      return
    }
    if (!rec.affiliation || rec.affiliation.trim() === (before ?? '').trim()) return
    edits.current++
    setRows((cur) =>
      cur.map((r) =>
        r.k === k && (r.a.affiliation ?? '') === (before ?? '')
          ? { ...r, a: { ...r.a, affiliation: rec.affiliation, affiliationRor: null } }
          : r,
      ),
    )
    setDirty(true)
    void matchAffiliations([{ k, affiliation: rec.affiliation }])
  }
  const fillRow = (k: number, f: FoundAuthor) => {
    const row = rows.find((r) => r.k === k)
    if (!row) return
    const a = foundFields(f, row.a)
    const changed = newAffiliation(f, row.a)
    update(
      rows.map((r) =>
        r.k === k ? { ...r, a, note: note(f), split: f.familyName ? f.split : r.split } : r,
      ),
    )
    setFinding(null)
    focusField(k, 'givenName')
    if (changed) void matchAffiliations([{ k, affiliation: a.affiliation }])
    if (f.source === 'orcid' && f.orcid) void fillAffiliation(k, f.orcid, a.affiliation)
  }
  const addFound = (f: FoundAuthor) => {
    const keep = rows.filter((r) => !isBlankAuthor(r.a))
    const a = foundFields(f, blank())
    const [added] = toRows([a])
    update([...keep, { ...added!, note: note(f), split: f.split }])
    focusField(added!.k, 'email')
    if (a.affiliation) void matchAffiliations([{ k: added!.k, affiliation: a.affiliation }])
    if (f.source === 'orcid' && f.orcid) void fillAffiliation(added!.k, f.orcid, a.affiliation)
  }
  const closeFind = () => {
    const at = finding
    setFinding(null)
    requestAnimationFrame(() =>
      document.getElementById(at === 'new' ? 'find-author-toggle' : `author-${at}-find`)?.focus(),
    )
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

  const preview = bulk ? parseAuthorLines(bulk).map(fromFullName) : []

  return (
    <div>
      <StepIntro title="Authors">
        List all authors in the same order as on the manuscript, each with an email address. Each
        author gets one email when first listed on the preprint; decisions go to the submitter and
        the corresponding author. Email addresses are never shown publicly. The corresponding author
        is the first author unless you choose another. ORCID iDs are not typed in: co-authors add
        theirs by signing in to PsyArXiv with the email listed here and connecting ORCID to their
        account.
      </StepIntro>

      {sub.missing.some((m) => m.key === 'orcid') ? (
        <Notice
          tone="warning"
          title="Connect your ORCID iD"
          className="mb-4"
          action={
            <a
              href={connectUrl('orcid', location.pathname + location.search)}
              className="btn btn-secondary btn-sm"
            >
              Connect ORCID
            </a>
          }
        >
          To submit, sign in to ORCID once to connect your iD to your account. A typed iD isn't
          enough: signing in shows it is yours. You come back here afterward.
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
                {a.userId && a.userId === me ? (
                  <span className="badge border-brand-200 bg-brand-50 text-brand-700">You</span>
                ) : null}
                {a.userId && a.userId === sub.submitterId ? (
                  <span className="badge border-line text-muted">Submitter</span>
                ) : null}
                {editable ? (
                  <label className="text-ink-soft inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="corresponding-author"
                      checked={i === corresponding}
                      onChange={() => setCorresponding(r.k)}
                    />
                    Corresponding author
                  </label>
                ) : i === corresponding ? (
                  <span className="badge">Corresponding author</span>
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
                      id={`author-${r.k}-find`}
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setFinding(finding === r.k ? null : r.k)}
                      aria-expanded={finding === r.k}
                      aria-label={`Find author ${n} on PsyArXiv or in ORCID`}
                      title="Find on PsyArXiv or in ORCID"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => focusField(insertAt(i, [blank()])[0]!.k, 'givenName')}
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
                    ['givenName', 'Given names', 'As in the manuscript'],
                    ['familyName', 'Family name', 'Or the only name, if just one'],
                    ['email', 'Email', 'Required'],
                    ['affiliation', 'Affiliation', 'Institution'],
                  ] as const
                ).map(([field, label, ph]) => {
                  const id = `author-${r.k}-${field}`
                  const started = !isBlankAuthor(a)
                  // An entry tied to an account lists the account's address, which KF verified.
                  // An older draft may not have it yet; the next save fills it in.
                  const accountEmail =
                    field === 'email' && !!a.userId && (a.userId === me || a.emailOnFile !== false)
                  const message = accountEmail
                    ? a.userId === me
                      ? 'Your account’s address. To list another, change your account’s email.'
                      : 'On file: they have an account here. Only they and the moderators see it.'
                    : field === 'email' && emailBad(a.email)
                      ? 'This email address is not valid.'
                      : field === 'email' && started && !filled(a.email)
                        ? 'An email address is needed before you submit.'
                        : field === 'familyName' && started && !filled(a.familyName)
                          ? 'Each author needs a family name.'
                          : field === 'familyName' && r.split
                            ? splitNote(r.split)
                            : field === 'familyName' && r.note
                              ? r.note
                              : null
                  const bad =
                    !!message &&
                    !accountEmail &&
                    message !== r.note &&
                    !(r.split && message === splitNote(r.split))
                  return (
                    <div key={field}>
                      <label htmlFor={id} className="label text-xs">
                        {label}
                        {field === 'familyName' || field === 'email' ? (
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
                          className={`input ${accountEmail ? 'bg-paper text-ink-soft' : ''}`}
                          type={field === 'email' ? 'email' : 'text'}
                          value={a[field] ?? ''}
                          placeholder={accountEmail && a.userId !== me ? 'Address on file' : ph}
                          disabled={!editable}
                          readOnly={accountEmail}
                          required={field === 'familyName' || field === 'email'}
                          aria-invalid={bad}
                          aria-describedby={message ? `${id}-hint` : undefined}
                          onChange={(e) => edit(r.k, field, e.target.value)}
                        />
                      )}
                      {message ? (
                        <p
                          id={`${id}-hint`}
                          className={`hint ${bad ? 'text-accent-700' : 'text-muted'}`}
                        >
                          {message}
                          {accountEmail && a.userId === me && ctx?.accountUrl ? (
                            <>
                              {' '}
                              <a
                                href={ctx.accountUrl}
                                className="link"
                                target="_blank"
                                rel="noreferrer"
                              >
                                Account settings
                              </a>
                            </>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              {a.userId && a.userId === sub.submitterId ? null : (
                <AccessField
                  id={`author-${r.k}-access`}
                  value={a.access ?? 'view'}
                  disabled={!editable}
                  signedIn={!!a.userId}
                  onChange={(v) =>
                    update(rows.map((x) => (x.k === r.k ? { ...x, a: { ...x.a, access: v } } : x)))
                  }
                />
              )}
              {a.orcid ? (
                <p className="text-muted mt-2 text-xs">
                  ORCID iD{' '}
                  <a
                    href={`https://orcid.org/${a.orcid}`}
                    className="link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {a.orcid}
                  </a>
                  , from their account
                </p>
              ) : null}
              {finding === r.k ? (
                <FindAuthor
                  className="border-line mt-3 rounded-md border p-3"
                  id={`author-${r.k}-search`}
                  label={`Find author ${n}`}
                  initial={joinName(a.givenName, a.familyName)}
                  onPick={(f) => fillRow(r.k, f)}
                  onClose={closeFind}
                />
              ) : null}
            </li>
          )
        })}
      </ol>

      {editable ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => focusField(insertAt(rows.length, [blank()])[0]!.k, 'givenName')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add an author
          </button>
          <button
            id="find-author-toggle"
            type="button"
            className="btn btn-ghost"
            aria-expanded={finding === 'new'}
            onClick={() => {
              setFinding(finding === 'new' ? null : 'new')
              setBulk(null)
            }}
          >
            <Search className="h-4 w-4" aria-hidden="true" /> Find an author
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={bulk != null}
            onClick={() => {
              setBulk(bulk == null ? '' : null)
              setFinding(null)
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

      {finding === 'new' ? (
        <FindAuthor
          id="find-author"
          label="Find an author"
          onPick={(f) => {
            addFound(f)
            setFinding(null)
          }}
          onClose={closeFind}
        />
      ) : null}

      {bulk != null ? (
        <div className="card mt-4 p-4">
          <label htmlFor="bulk-authors" className="label">
            Paste authors, one per line
          </label>
          <p className="hint mb-2">
            Name, email, and affiliation, separated by commas or tabs (rows copied from a
            spreadsheet also work). Name and email are required; affiliation is optional. Write a
            name as Given Family, or as "Family, Given" in double quotes, which leaves no doubt
            about where the family name starts.
          </p>
          <textarea
            id="bulk-authors"
            rows={6}
            className="input font-mono text-sm"
            value={bulk}
            placeholder={
              'Jane Smith, jane@uni.edu, University of Somewhere\n"van der Berg, Anna", anna@inst.org'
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
                    <th className="py-1 pr-2 font-medium">Given names</th>
                    <th className="py-1 pr-2 font-medium">Family name</th>
                    <th className="py-1 pr-2 font-medium">Email</th>
                    <th className="py-1 font-medium">Affiliation</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 50).map((a, i) => (
                    <tr key={i} className="border-line border-t">
                      <td className="py-1 pr-2">{a.givenName || '–'}</td>
                      <td className="py-1 pr-2">
                        {a.familyName}
                        {a.splitFrom ? (
                          <span className="text-accent-700 ml-1" title="Guessed from word order">
                            (check)
                          </span>
                        ) : null}
                      </td>
                      <td className={`py-1 pr-2 ${emailBad(a.email) ? 'text-accent-700' : ''}`}>
                        {a.email || '–'}
                      </td>
                      <td className="py-1">{a.affiliation || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.some((a) => a.splitFrom) ? (
                <p className="hint text-muted">
                  (check) marks a family name guessed from the word order. Correct it in the list
                  after adding, if it is wrong.
                </p>
              ) : null}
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

/**
 * What a co-author may do with the submission and the preprint it becomes.
 * They get it when they sign in with the email on their row.
 */
function AccessField({
  id,
  value,
  disabled,
  signedIn,
  onChange,
}: {
  id: string
  value: 'edit' | 'view'
  disabled: boolean
  signedIn: boolean
  onChange: (v: 'edit' | 'view') => void
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={id} className="text-ink-soft">
        Access
      </label>
      <select
        id={id}
        className="input h-8 w-auto py-0 text-sm"
        value={value}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.value === 'edit' ? 'edit' : 'view')}
      >
        <option value="view">Can view</option>
        <option value="edit">Can edit</option>
      </select>
      <span id={`${id}-hint`} className="text-muted text-xs">
        {value === 'edit'
          ? 'Can change this submission and the preprint, as you can.'
          : 'Sees it under My preprints, with no changes.'}{' '}
        {signedIn ? 'Signed in.' : 'Applies once they sign in with this email.'}
      </span>
    </div>
  )
}
