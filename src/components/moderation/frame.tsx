/**
 * The moderation area's shared frame and controls, so the queue, the decision history and the
 * withdrawal lists look and behave alike: one page header, one tab bar, one segmented control,
 * one filter bar with a visible label on every control, one list-row card.
 */
import { ArrowLeft, LayoutList, Table2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { Loading, Page, PageHeader } from '~/components/ui'

import { RoleGate } from './Gate'

/** Role gate, page container, and title. The staff sidebar is the navigation. */
export function ModFrame({
  title,
  subtitle,
  actions,
  children,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <RoleGate need="moderator">
      <Page>
        <PageHeader title={title} subtitle={subtitle} actions={actions} />
        {children}
      </Page>
    </RoleGate>
  )
}

/**
 * A row of mutually exclusive views (queue tabs, "Requests here | OSF history"). Buttons with
 * `aria-pressed`, so screen readers announce which view is on.
 */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { key: K; label: ReactNode; count?: number | undefined }[]
  value: K
  onChange: (key: K) => void
}) {
  return (
    <div role="group" aria-label={label} className="mb-4 flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.key === value
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.key)}
            className={`btn btn-sm ${on ? 'btn-primary' : 'btn-secondary'}`}
          >
            {o.label}
            {o.count != null ? (
              <span className="tabular-nums opacity-80">{o.count.toLocaleString('en')}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

/** The filter row above a list: every control labeled, all aligned on their bottom edge. */
export function FilterBar({
  children,
  wide = 'sm:flex sm:flex-wrap',
}: {
  children: ReactNode
  /** The layout past a phone's width, for a bar with more controls than one line holds. */
  wide?: string
}) {
  // Two to a row on a phone (the search takes a full row), one line on wider screens.
  return (
    // Selects render a couple of pixels shorter than text inputs; pin both (and any button) to
    // one height so labels and bottom edges line up across the row.
    <div
      className={`mb-5 grid grid-cols-2 items-end gap-3 [&_.btn]:h-[2.625rem] [&_.input]:h-[2.625rem] ${wide}`}
    >
      {children}
    </div>
  )
}

/** One labeled control in a FilterBar. `grow` lets the search field take the free space. */
export function Field({
  id,
  label,
  grow = false,
  children,
}: {
  id: string
  label: string
  grow?: boolean
  children: ReactNode
}) {
  return (
    <div className={grow ? 'col-span-2 min-w-56 sm:flex-1' : 'min-w-0'}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children}
    </div>
  )
}

/** A clickable card row in a moderation list. Dashed when it is history from OSF. */
export function ListRow({
  to,
  osf = false,
  children,
}: {
  to: string
  osf?: boolean
  children: ReactNode
}) {
  return (
    <li>
      <Link
        to={to}
        className={`card hover:border-brand-300 focus-visible:border-brand-400 block px-4 py-3 transition-colors ${osf ? 'border-dashed' : ''}`}
      >
        {children}
      </Link>
    </li>
  )
}

/** A ListRow's dates and names: at the right on wider screens, under the title on a phone. */
export function RowMeta({ children }: { children: ReactNode }) {
  return (
    <div className="text-muted w-full text-xs sm:w-auto sm:shrink-0 sm:text-right">{children}</div>
  )
}

/** The list itself; dims while a new page or filter is loading over the old results. */
export function RowList({ stale = false, children }: { stale?: boolean; children: ReactNode }) {
  return (
    <ul
      aria-busy={stale}
      className={`space-y-2.5 transition-opacity ${stale ? 'opacity-60' : 'opacity-100'}`}
    >
      {children}
    </ul>
  )
}

/** Badge tones used across the moderation area. */
export const TONE = {
  neutral: 'border-line bg-paper text-ink-soft',
  brand: 'border-brand-200 bg-brand-50 text-brand-700',
  info: 'border-sky-300 bg-sky-50 text-sky-900',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  danger: 'border-accent-400 bg-accent-50 text-accent-700',
} as const

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof TONE
  children: ReactNode
}) {
  return <span className={`badge ${TONE[tone]}`}>{children}</span>
}

/**
 * A titled panel on the review, preprint and withdrawal screens. One heading style (small
 * uppercase label) and one padding, with an optional action at the right of the heading.
 */
export function Panel({
  id,
  title,
  action,
  children,
  className = '',
}: {
  id: string
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section aria-labelledby={id} className={`card p-4 ${className}`}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 id={id} className="text-muted font-sans text-sm font-semibold tracking-wide uppercase">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A small uppercase label above a value inside a panel ("Title", "Abstract"). */
export function FieldLabel({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`text-muted text-xs font-semibold tracking-wide uppercase ${className}`}>
      {children}
    </div>
  )
}

/** The review screen's placeholder while a submission loads: the two-pane shape, shimmering. */
export function ReviewSkeleton() {
  return (
    <div className="w-full max-w-[110rem] px-4 py-7 sm:px-6 lg:px-10">
      <Loading label="Loading the submission" variant="inline" />
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(24rem,1fr)]">
        <Loading label="Loading the manuscript" variant="block" />
        <Loading label="Loading the details" rows={5} />
      </div>
    </div>
  )
}

/**
 * One outcome in a decision (accept / revise / reject / decline; approve / decline a
 * withdrawal): a radio styled as an equal-weight card. Nothing is preselected.
 */
export function ChoiceCard({
  name,
  checked,
  onChange,
  label,
  hint,
  tone = 'peer-checked:border-brand-600 peer-checked:bg-brand-50',
  base = 'border-line bg-surface',
  icon,
}: {
  name: string
  checked: boolean
  onChange: () => void
  label: ReactNode
  hint?: ReactNode
  /** `peer-checked:` classes for the selected state. */
  tone?: string
  /** Border and background before it is chosen. */
  base?: string
  /** Shown before the label, decorative: the label says what it is. */
  icon?: ReactNode
}) {
  return (
    <label className="relative block cursor-pointer">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="peer sr-only"
      />
      <span
        className={`${base} peer-focus-visible:ring-brand-300 hover:border-brand-300 flex h-full gap-2 rounded-md border px-3 py-2 transition peer-focus-visible:ring-2 ${tone}`}
      >
        {icon ? (
          <span className="mt-0.5 shrink-0" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <span className="block">
          <span className="text-ink block text-sm font-semibold">{label}</span>
          {hint ? (
            <span className="text-ink-soft mt-0.5 block text-xs leading-snug">{hint}</span>
          ) : null}
        </span>
      </span>
    </label>
  )
}

/** "← Queue", "← Withdrawal requests": the way back to the list a detail page came from. */
/**
 * Where a staff detail page sits: its list, a slash, and this page ("Preprints / c42qt"). The
 * sidebar already offers the way back to every list, so no arrow.
 */
export function Breadcrumb({
  to,
  label,
  children,
}: {
  to: string
  label: string
  /** This page: a name, or a control such as the review screen's pager. */
  children?: ReactNode
}) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <Link to={to} className="text-ink-soft hover:text-ink">
        {label}
      </Link>
      {children ? (
        <>
          <span aria-hidden="true" className="text-muted">
            /
          </span>
          {typeof children === 'string' ? (
            <span aria-current="page" className="text-ink">
              {children}
            </span>
          ) : (
            children
          )}
        </>
      ) : null}
    </nav>
  )
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="text-ink-soft hover:text-ink mb-3 inline-flex items-center gap-1 text-sm"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {children}
    </Link>
  )
}

/**
 * A message on the record: what was sent to the authors, what the author wrote, or a
 * moderators-only note (`private`, tinted so it is never mistaken for something sent).
 */
export function MessageBlock({
  label,
  icon,
  tone = 'sent',
  children,
}: {
  label: ReactNode
  icon?: ReactNode
  tone?: 'sent' | 'private'
  children: ReactNode
}) {
  const cls =
    tone === 'private'
      ? 'border-amber-200 bg-amber-50 text-amber-950'
      : 'border-line bg-paper text-ink-soft'
  return (
    <div className={`mt-1.5 rounded-md border px-3 py-2 text-sm whitespace-pre-wrap ${cls}`}>
      <div
        className={`mb-1 flex items-center gap-1 text-xs font-medium ${tone === 'private' ? 'text-amber-800' : 'text-muted'}`}
      >
        {icon}
        {label}
      </div>
      {children}
    </div>
  )
}

/** Keyboard key, as shown in the review screen's shortcut list. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border-line bg-paper text-ink-soft rounded border px-1.5 py-0.5 font-mono text-[11px]">
      {children}
    </kbd>
  )
}

// --- Cards or table -----------------------------------------------------------

export type ListLayout = 'cards' | 'table'
const LAYOUT_KEY = 'psyarxiv:mod-layout'

/**
 * Cards or a table for the moderation lists — one choice for the queue and the decision
 * history, remembered in this browser. Both are offered so the moderators can say which they
 * work better in.
 */
export function useListLayout(): [ListLayout, (l: ListLayout) => void] {
  const [layout, setLayout] = useState<ListLayout>(() => {
    try {
      return localStorage.getItem(LAYOUT_KEY) === 'table' ? 'table' : 'cards'
    } catch {
      return 'cards'
    }
  })
  const set = (l: ListLayout) => {
    setLayout(l)
    try {
      localStorage.setItem(LAYOUT_KEY, l)
    } catch {
      // Not remembered; the choice still applies to this page.
    }
  }
  return [layout, set]
}

export function LayoutToggle({
  value,
  onChange,
}: {
  value: ListLayout
  onChange: (l: ListLayout) => void
}) {
  const opt = (l: ListLayout, label: string, Icon: typeof Table2) => (
    <button
      type="button"
      aria-pressed={value === l}
      onClick={() => onChange(l)}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
        value === l ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-brand-50 hover:text-ink'
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" /> {label}
    </button>
  )
  return (
    <div
      role="group"
      aria-label="Layout"
      className="border-line bg-surface inline-flex overflow-hidden border"
      style={{ borderRadius: 'var(--radius-button)' }}
    >
      {opt('cards', 'Cards', LayoutList)}
      {opt('table', 'Table', Table2)}
    </div>
  )
}

/**
 * A dense table for the moderation lists. Each row opens its item on click; the first cell's
 * link is there for keyboard and screen-reader users (and middle-click).
 */
export function ModTable({
  caption,
  head,
  stale = false,
  children,
}: {
  caption: string
  head: ReactNode[]
  stale?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={`card overflow-x-auto transition-opacity ${stale ? 'opacity-60' : 'opacity-100'}`}
      aria-busy={stale}
    >
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-line bg-paper text-muted border-b text-left text-xs font-semibold tracking-wide uppercase">
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-line divide-y">{children}</tbody>
      </table>
    </div>
  )
}

export function ModTableRow({ to, children }: { to: string; children: ReactNode }) {
  const navigate = useNavigate()
  return (
    <tr
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a,button')) return
        navigate(to)
      }}
      className="hover:bg-brand-50 cursor-pointer align-top"
    >
      {children}
    </tr>
  )
}

/** A table cell; `nowrap` for dates and counts. */
export function Td({
  children,
  nowrap = false,
  className = '',
}: {
  children: ReactNode
  nowrap?: boolean
  className?: string
}) {
  return (
    <td className={`px-3 py-2.5 ${nowrap ? 'whitespace-nowrap' : ''} ${className}`}>{children}</td>
  )
}
