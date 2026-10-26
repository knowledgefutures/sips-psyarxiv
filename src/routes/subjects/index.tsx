/**
 * The subject taxonomy as one list. The inherited top level is lopsided (one root holds almost
 * everything; four have no children), so its second level is shown as the fields, under muted
 * group headings, and childless roots are gathered under "Other areas". A filter narrows all of it.
 */
import { Search as SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageLoading, StatusPage } from '~/components/public/states'
import { Page, PageHeader } from '~/components/ui'
import { formatNumber, useSubjects, type SubjectNode } from '~/lib/catalog'

interface Field {
  subject: SubjectNode
  subfields: SubjectNode[]
}

interface Group {
  key: string
  heading: string
  root?: SubjectNode
  fields: Field[]
}

const byName = (a: SubjectNode, b: SubjectNode) => a.name.localeCompare(b.name)

function buildGroups(list: SubjectNode[]): Group[] {
  const children = new Map<string | null, SubjectNode[]>()
  for (const s of list) {
    const arr = children.get(s.parentId) ?? []
    arr.push(s)
    children.set(s.parentId, arr)
  }
  const kidsOf = (s: SubjectNode) => (children.get(s.id) ?? []).toSorted(byName)
  const roots = (children.get(null) ?? []).toSorted((a, b) => b.count - a.count)
  // A root gets its own section only when its fields have subfields. One whose children are all
  // leaves (Neuroscience) reads like any other field, its children listed inline beneath it.
  const sectioned = (r: SubjectNode) => kidsOf(r).some((k) => kidsOf(k).length)
  const groups: Group[] = roots.filter(sectioned).map((r) => ({
    key: r.id,
    heading: r.name,
    root: r,
    fields: kidsOf(r).map((k) => ({ subject: k, subfields: kidsOf(k) })),
  }))
  const loose = roots.filter((r) => !sectioned(r)).toSorted(byName)
  if (loose.length)
    groups.push({
      key: 'other',
      heading: 'Other areas',
      fields: loose.map((r) => ({ subject: r, subfields: kidsOf(r) })),
    })
  return groups
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Names are short ASCII taxonomy terms, so folded offsets line up with the original. */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text
  const at = fold(text).indexOf(query)
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

/** A field stays if its name matches (with all its subfields) or any subfield does (with just those). */
function filterGroups(groups: Group[], query: string): Group[] {
  if (!query) return groups
  const hit = (s: SubjectNode) => fold(s.name).includes(query)
  return groups
    .map((g) => ({
      ...g,
      fields: g.fields.flatMap((f) => {
        if (hit(f.subject)) return [f]
        const subfields = f.subfields.filter(hit)
        return subfields.length ? [{ ...f, subfields }] : []
      }),
    }))
    .filter((g) => g.fields.length)
}

export default function SubjectsPage() {
  const { data, error, isLoading } = useSubjects()
  const [params, setParams] = useSearchParams()
  // The box owns the text; the URL follows it so a filtered view can be shared. Reading the
  // box from the URL drops keystrokes while navigation catches up.
  const [raw, setFilter] = useState(() => params.get('filter') ?? '')
  const query = fold(raw.trim())
  useEffect(() => {
    setParams(
      (p) => {
        if (raw) p.set('filter', raw)
        else p.delete('filter')
        return p
      },
      { replace: true },
    )
  }, [raw, setParams])

  if (isLoading) return <PageLoading label="Loading subjects" variant="block" />
  if (error || !data) return <StatusPage title="Subjects could not be loaded" error={error} />

  const visible = data.filter((s) => s.active || s.count > 0)
  const groups = buildGroups(visible)
  const shown = filterGroups(groups, query)
  const hit = (s: SubjectNode) => fold(s.name).includes(query)
  const matches = shown.reduce(
    (n, g) =>
      n + g.fields.reduce((m, f) => m + Number(hit(f.subject)) + f.subfields.filter(hit).length, 0),
    0,
  )

  return (
    <Page width="reading">
      <PageHeader
        title="Subjects"
        subtitle={`${formatNumber(visible.length)} subjects. Counts are of published preprints and include those filed under a subject's subfields.`}
      />

      <div className="relative mb-2">
        <SearchIcon
          className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <label htmlFor="subject-filter" className="sr-only">
          Filter subjects
        </label>
        <input
          id="subject-filter"
          type="search"
          value={raw}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setFilter('')
          }}
          placeholder="Filter subjects, e.g. memory, anxiety, language"
          className="input pl-9"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <p className="text-muted mb-6 min-h-5 text-sm" aria-live="polite">
        {query
          ? matches
            ? `${formatNumber(matches)} ${matches === 1 ? 'subject matches' : 'subjects match'}`
            : null
          : null}
      </p>

      {query && !shown.length ? (
        <div className="border-line border-t py-10 text-center">
          <p className="text-ink-soft">No subjects match “{raw.trim()}”.</p>
          <Link
            to={`/search?q=${encodeURIComponent(raw.trim())}`}
            className="link mt-2 inline-block text-sm"
          >
            Search preprints for “{raw.trim()}” instead
          </Link>
        </div>
      ) : null}

      {shown.map((g) => (
        <section key={g.key} aria-labelledby={`group-${g.key}`} className="mb-10">
          <h2
            id={`group-${g.key}`}
            className="border-line text-muted mb-1 flex items-baseline justify-between gap-3 border-b pb-2 font-sans text-xs font-semibold tracking-wide uppercase"
          >
            {g.root ? (
              <Link to={`/subjects/${g.root.id}`} className="hover:text-brand-700 hover:underline">
                {g.heading}
              </Link>
            ) : (
              g.heading
            )}
            {g.root ? (
              <span className="font-normal tabular-nums">{formatNumber(g.root.count)}</span>
            ) : null}
          </h2>
          <ul>
            {g.fields.map((f) => (
              <FieldRow key={f.subject.id} field={f} query={query} />
            ))}
          </ul>
        </section>
      ))}
    </Page>
  )
}

function FieldRow({ field, query }: { field: Field; query: string }) {
  const { subject, subfields } = field
  return (
    <li className="border-line/60 border-b py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-4">
        <Link
          to={`/subjects/${subject.id}`}
          className="text-ink hover:text-brand-700 font-medium hover:underline"
        >
          <Highlight text={subject.name} query={query} />
        </Link>
        <span className="text-muted shrink-0 text-sm tabular-nums">
          {formatNumber(subject.count)}
        </span>
      </div>
      {subfields.length ? (
        <ul
          aria-label={`${subject.name} subfields`}
          className="text-muted mt-1 flex flex-wrap text-sm leading-relaxed"
        >
          {subfields.map((s, i) => (
            <li key={s.id}>
              <Link to={`/subjects/${s.id}`} className="hover:text-brand-700 hover:underline">
                <Highlight text={s.name} query={query} />
              </Link>
              {i < subfields.length - 1 ? (
                <span aria-hidden="true" className="text-brand-200 mx-2">
                  ·
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  )
}
