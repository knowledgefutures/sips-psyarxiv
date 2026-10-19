/** Small presentational pieces for the public pages. */
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  FileCheck2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import type { AuthorRef } from '~/lib/catalog'

export function SectionTitle({
  title,
  subtitle,
  action,
  id,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  id?: string
}) {
  return (
    <div className="section-title mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="text-2xl">
          {title}
        </h2>
        {subtitle ? <p className="text-muted mt-1 text-sm">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  )
}

/**
 * A sidebar card: the preprint page's metadata, versions, cite and share; an author's
 * employment, coauthors and subjects. One padding and one small heading for all of them.
 */
export function SideCard({
  title,
  icon,
  id,
  children,
}: {
  title: ReactNode
  icon?: ReactNode
  id?: string
  children: ReactNode
}) {
  return (
    <section className="card p-5" aria-labelledby={id}>
      <h2 id={id} className="mb-3 flex items-center gap-2 font-sans text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * A sidebar card that folds: the heading and a one-line summary stay visible when closed. A
 * native <details>, so it opens with the keyboard and works without script.
 */
export function SideSection({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string
  summary?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <details className="card group" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
        <h2 className="font-sans text-sm font-semibold">{title}</h2>
        {summary ? (
          <span className="text-muted ml-auto min-w-0 truncate text-xs">{summary}</span>
        ) : null}
        <ChevronDown
          className={`text-muted h-4 w-4 shrink-0 transition-transform group-open:rotate-180 ${summary ? '' : 'ml-auto'}`}
          aria-hidden="true"
        />
      </summary>
      <div className="border-line border-t px-5 pt-3 pb-5">{children}</div>
    </details>
  )
}

export function MoreLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="text-brand-600 hover:text-brand-700 inline-flex items-center gap-1 text-sm font-medium"
    >
      {children} <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  )
}

export function DataBadge() {
  return (
    <span className="badge border-emerald-200 bg-emerald-50 text-emerald-800">
      <Database className="h-3 w-3" aria-hidden="true" /> Open data
    </span>
  )
}

export function PreregBadge() {
  return (
    <span className="badge border-amber-200 bg-amber-50 text-amber-900">
      <FileCheck2 className="h-3 w-3" aria-hidden="true" /> Preregistered
    </span>
  )
}

export function WithdrawnBadge() {
  return <span className="badge border-accent-400 bg-accent-50 text-accent-700">Withdrawn</span>
}

/**
 * An ORCID iD link. A verified iD (the author signed in to OSF with it) is the solid green
 * mark with a tick; an iD typed into a profile but never verified is an outline. The
 * difference is in the label and title too, not colour alone.
 */
export function OrcidLink({
  orcid,
  name,
  verified = false,
}: {
  orcid: string
  name: string
  verified?: boolean
}) {
  const label = verified
    ? `Verified ORCID record for ${name}`
    : `ORCID record for ${name} (not verified)`
  return (
    <a
      href={`https://orcid.org/${orcid}`}
      target="_blank"
      rel="noreferrer"
      title={verified ? `ORCID ${orcid} · verified` : `ORCID ${orcid} · not verified`}
      aria-label={label}
      className={`ml-0.5 inline-flex h-3.5 items-center justify-center gap-px rounded-full px-[3px] align-[-1px] text-[8px] font-bold no-underline ${
        verified ? 'bg-emerald-600 text-white' : 'border-muted text-muted border bg-transparent'
      }`}
    >
      iD{verified ? <span aria-hidden="true">✓</span> : null}
    </a>
  )
}

/** "ORCID iD ✓ Verified" in full, for author pages and the preprint's author list. */
export function OrcidBadge({ orcid, verified }: { orcid: string; verified: boolean }) {
  return (
    <a
      href={`https://orcid.org/${orcid}`}
      target="_blank"
      rel="noreferrer"
      className={`badge no-underline ${
        verified
          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
          : 'border-line bg-surface text-ink-soft'
      }`}
    >
      ORCID {orcid}
      <span className="font-semibold">{verified ? '· ✓ Verified' : '· Not verified'}</span>
    </a>
  )
}

/** Author names linked to their pages, truncated with "+N more". */
export function AuthorLinks({
  authors,
  total,
  max = 6,
  orcid = false,
}: {
  authors: AuthorRef[]
  total?: number
  max?: number
  orcid?: boolean
}) {
  const shown = authors.slice(0, max)
  const more = (total ?? authors.length) - shown.length
  return (
    <>
      {shown.map((a, i) => (
        <span key={`${a.id}-${i}`}>
          <Link
            to={`/authors/${encodeURIComponent(a.id)}`}
            title={a.affiliation ?? undefined}
            className="hover:text-brand-700 hover:underline"
          >
            {a.name}
          </Link>
          {orcid && a.orcid ? (
            <OrcidLink orcid={a.orcid} name={a.name} verified={a.orcidVerified} />
          ) : null}
          {i < shown.length - 1 ? ', ' : ''}
        </span>
      ))}
      {more > 0 ? <span className="text-muted"> +{more} more</span> : null}
    </>
  )
}

export function Pagination({
  page,
  total,
  perPage,
  onPage,
}: {
  page: number
  total: number
  perPage: number
  onPage: (p: number) => void
}) {
  const last = Math.max(1, Math.ceil(total / perPage))
  if (last <= 1) return null
  const pages = new Set([1, page - 1, page, page + 1, last].filter((p) => p >= 1 && p <= last))
  const list = [...pages].sort((a, b) => a - b)
  return (
    <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-1">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
      </button>
      {list.map((p, i) => (
        <span key={p} className="flex items-center gap-1">
          {i > 0 && p - list[i - 1]! > 1 ? <span className="text-muted px-1">…</span> : null}
          <button
            type="button"
            aria-current={p === page ? 'page' : undefined}
            className={`btn btn-sm ${p === page ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => onPage(p)}
          >
            {p.toLocaleString('en-US')}
          </button>
        </span>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page >= last}
        onClick={() => onPage(page + 1)}
      >
        Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  )
}

export function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-line flex justify-between gap-4 border-b py-2.5 text-sm last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink text-right font-medium break-words">{children}</dd>
    </div>
  )
}
