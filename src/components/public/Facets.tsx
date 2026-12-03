/**
 * The search sidebar: subjects as a tree, first-posted years in date order,
 * all three licenses, and the open-data / preregistration assertions. Counts are for the
 * current query and filters.
 */
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import type { Facets as FacetData } from '~/lib/catalog'
import { formatNumber, useSubjects } from '~/lib/catalog'

type Setter = (key: string, values: string[] | string | null) => void
/** Several parameters in one change to the address. */
type ManySetter = (changes: Record<string, string[] | string | null>) => void

interface Props {
  facets: FacetData | undefined
  loading: boolean
  params: URLSearchParams
  set: Setter
  setMany: ManySetter
}

// The divider and spacing sit on a wrapper: a fieldset draws its legend on its own top edge,
// outside its padding, which put the space below the heading instead of above it.
function FacetGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-line border-b py-4 first:pt-0 last:border-0">
      <fieldset>
        <legend className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase">
          {title}
        </legend>
        {children}
      </fieldset>
    </div>
  )
}

function CheckRow({
  label,
  count,
  checked,
  onChange,
  indent = 0,
}: {
  label: string
  count: number | undefined
  checked: boolean
  onChange: (on: boolean) => void
  indent?: number
}) {
  return (
    <label
      className="hover:bg-brand-50 flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm"
      style={{ paddingLeft: `${0.25 + indent * 1.1}rem` }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 accent-[var(--brand)]"
      />
      <span className="text-ink flex-1 leading-snug">{label}</span>
      {count != null ? (
        <span className="text-muted text-xs tabular-nums">{formatNumber(count)}</span>
      ) : null}
    </label>
  )
}

/**
 * Placeholder rows while the counts load, the height of the real list, so the sidebar doesn't
 * grow under the reader's pointer when they arrive.
 */
function FacetSkeleton({ rows }: { rows: number }) {
  return (
    <ul aria-hidden="true" className="space-y-2 py-1">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex animate-pulse items-center justify-between gap-3">
          <span className="bg-brand-50 h-3 rounded" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
          <span className="bg-brand-50 h-3 w-8 rounded" />
        </li>
      ))}
    </ul>
  )
}

function SubjectFacet({ facets, params, set }: Omit<Props, 'loading' | 'setMany'>) {
  const selected = params.getAll('subject').flatMap((s) => s.split(','))
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [all, setAll] = useState(false)
  // A search too broad to count by subject: every subject, in catalog order, without numbers.
  const uncounted = facets?.subjectsCounted === false
  const tree = useSubjects()

  const { roots, children } = useMemo(() => {
    const list = uncounted ? (tree.data ?? []).filter((s) => s.active) : (facets?.subjects ?? [])
    const ids = new Set(list.map((s) => s.id))
    const children = new Map<string, typeof list>()
    const roots: typeof list = []
    for (const s of list) {
      if (s.parentId && ids.has(s.parentId)) {
        const arr = children.get(s.parentId) ?? []
        arr.push(s)
        children.set(s.parentId, arr)
      } else if (!s.parentId) roots.push(s)
    }
    for (const arr of children.values()) arr.sort((a, b) => b.count - a.count)
    roots.sort((a, b) => b.count - a.count)
    return { roots, children }
  }, [facets, uncounted, tree.data])

  const toggle = (id: string, on: boolean) =>
    set('subject', on ? [...selected, id] : selected.filter((s) => s !== id))

  const shown = all ? roots : roots.slice(0, 10)
  const render = (s: (typeof roots)[number], depth: number): React.ReactNode => {
    const kids = children.get(s.id) ?? []
    const isOpen = open[s.id] ?? kids.some((k) => selected.includes(k.id))
    return (
      <li key={s.id}>
        <div className="flex items-start">
          {kids.length ? (
            <button
              type="button"
              onClick={() => setOpen((o) => ({ ...o, [s.id]: !isOpen }))}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${s.name}`}
              className="icon-btn mt-1 p-0.5"
              style={{ marginLeft: `${depth * 1.1}rem` }}
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span
              className="inline-block w-[1.125rem] shrink-0"
              style={{ marginLeft: `${depth * 1.1}rem` }}
            />
          )}
          <div className="min-w-0 flex-1">
            <CheckRow
              label={s.name}
              count={uncounted ? undefined : s.count}
              checked={selected.includes(s.id)}
              onChange={(on) => toggle(s.id, on)}
            />
          </div>
        </div>
        {kids.length && isOpen ? <ul>{kids.map((k) => render(k, depth + 1))}</ul> : null}
      </li>
    )
  }

  if (!facets || (uncounted && !tree.data)) return <FacetSkeleton rows={6} />
  if (!roots.length) return <p className="text-muted text-sm">No subjects for this search.</p>
  return (
    <>
      {uncounted ? (
        <p className="text-muted mb-1 text-xs">Too many results to count by subject.</p>
      ) : null}
      <ul>{shown.map((s) => render(s, 0))}</ul>
      {roots.length > 10 ? (
        <button type="button" className="btn-link mt-1 text-xs" onClick={() => setAll((a) => !a)}>
          {all ? 'Show fewer' : `Show all ${roots.length}`}
        </button>
      ) : null}
    </>
  )
}

function YearFacet({ facets, params, set, setMany }: Omit<Props, 'loading'>) {
  const years = facets?.years ?? []
  if (!facets) return <FacetSkeleton rows={8} />
  const max = Math.max(1, ...years.map((y) => y.count))
  const from = params.get('year_from')
  const to = params.get('year_to')
  const active = (y: number) => from === String(y) && to === String(y)
  return (
    <>
      <p className="text-muted mb-2 text-xs">By the year version 1 was first posted.</p>
      <ul className="space-y-0.5">
        {years.map((y) => (
          <li key={y.year}>
            <button
              type="button"
              aria-pressed={active(y.year)}
              onClick={() => {
                // Both bounds in one change: two changes in a row each start from the same
                // address, so the second undid the first.
                const year = active(y.year) ? null : String(y.year)
                setMany({ year_from: year, year_to: year })
              }}
              className={`group hover:bg-brand-50 flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-sm ${active(y.year) ? 'text-brand-700 font-semibold' : 'text-ink'}`}
            >
              <span className="w-10 tabular-nums">{y.year}</span>
              <span className="bg-brand-50 h-2 flex-1 overflow-hidden rounded-full">
                <span
                  className="bg-brand-400 block h-full rounded-full"
                  style={{ width: `${(y.count / max) * 100}%` }}
                />
              </span>
              <span className="text-muted w-12 text-right text-xs tabular-nums">
                {formatNumber(y.count)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-muted text-xs">
          From year
          <input
            type="number"
            inputMode="numeric"
            min={2016}
            max={2100}
            className="input mt-0.5 px-2 py-1"
            defaultValue={from ?? ''}
            key={`f-${from}`}
            onBlur={(e) => set('year_from', e.target.value || null)}
          />
        </label>
        <label className="text-muted text-xs">
          To year
          <input
            type="number"
            inputMode="numeric"
            min={2016}
            max={2100}
            className="input mt-0.5 px-2 py-1"
            defaultValue={to ?? ''}
            key={`t-${to}`}
            onBlur={(e) => set('year_to', e.target.value || null)}
          />
        </label>
      </div>
    </>
  )
}

export function FacetSidebar({ facets, loading, params, set, setMany }: Props) {
  const licenses = params.getAll('license').flatMap((s) => s.split(','))
  return (
    <div aria-busy={loading}>
      <FacetGroup title="Open science">
        <CheckRow
          label="Has open data"
          count={facets?.hasData}
          checked={params.get('has_data') === '1'}
          onChange={(on) => set('has_data', on ? '1' : null)}
        />
        <CheckRow
          label="Preregistered"
          count={facets?.hasPrereg}
          checked={params.get('has_prereg') === '1'}
          onChange={(on) => set('has_prereg', on ? '1' : null)}
        />
        <CheckRow
          label="Include withdrawn"
          count={undefined}
          checked={params.get('state') === 'all'}
          onChange={(on) => set('state', on ? 'all' : null)}
        />
      </FacetGroup>
      <FacetGroup title="Subject">
        <SubjectFacet facets={facets} params={params} set={set} />
      </FacetGroup>
      <FacetGroup title="Year first posted">
        <YearFacet facets={facets} params={params} set={set} setMany={setMany} />
      </FacetGroup>
      <FacetGroup title="License">
        {!facets ? <FacetSkeleton rows={3} /> : null}
        {(facets?.licenses ?? []).map((l) => (
          <CheckRow
            key={l.id}
            label={l.name}
            count={l.count}
            checked={licenses.includes(l.id)}
            onChange={(on) =>
              set('license', on ? [...licenses, l.id] : licenses.filter((x) => x !== l.id))
            }
          />
        ))}
      </FacetGroup>
    </div>
  )
}
