/** One preprint in a list: search results, author and subject pages, the home page. */
import { Link } from 'react-router'

import { formatDate } from '~/components/ui'
import { usePrefetchPreprint, type PreprintSummary } from '~/lib/catalog'

import { AuthorLinks, DataBadge, PreregBadge, WithdrawnBadge } from './bits'

export function PreprintCard({
  p,
  showSnippet = true,
  headingLevel = 'h3',
}: {
  p: PreprintSummary
  showSnippet?: boolean
  headingLevel?: 'h2' | 'h3'
}) {
  const H = headingLevel
  const prefetch = usePrefetchPreprint()
  return (
    <article className="pc border-line border-b py-5 first:pt-0 last:border-0">
      <div className="text-muted mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {p.subjects[0] ? (
          <Link
            to={`/subjects/${p.subjects[0].id}`}
            className="text-brand-600 hover:text-brand-700 font-semibold tracking-wide uppercase"
          >
            {p.subjects[0].name}
          </Link>
        ) : null}
        <span>
          Posted <time dateTime={p.firstPostedAt ?? undefined}>{formatDate(p.firstPostedAt)}</time>
        </span>
        {p.version > 1 ? (
          <span>
            · Version {p.version}, {formatDate(p.versionPostedAt)}
          </span>
        ) : null}
      </div>
      <H className="font-serif text-lg leading-snug">
        <Link
          to={`/preprint/${p.id}`}
          onMouseEnter={() => prefetch(p.id)}
          onFocus={() => prefetch(p.id)}
          className="text-ink hover:text-brand-700"
        >
          {p.title}
        </Link>
      </H>
      <p className="text-ink-soft mt-1 text-sm">
        <AuthorLinks authors={p.authors} total={p.authorCount} />
      </p>
      {showSnippet && (p.snippet || p.abstract) ? (
        p.snippet ? (
          <p
            className="text-ink-soft mt-2 line-clamp-3 text-sm"
            // The API escapes the abstract and adds only <mark>; see catalog/search.ts.
            dangerouslySetInnerHTML={{ __html: p.snippet }}
          />
        ) : (
          <p className="text-ink-soft mt-2 line-clamp-2 text-sm">{p.abstract}</p>
        )
      ) : null}
      {p.hasData || p.hasPrereg || p.state === 'withdrawn' ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {p.state === 'withdrawn' ? <WithdrawnBadge /> : null}
          {p.hasData ? <DataBadge /> : null}
          {p.hasPrereg ? <PreregBadge /> : null}
        </div>
      ) : null}
    </article>
  )
}

export function PreprintListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="space-y-6">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="border-line animate-pulse space-y-2 border-b pb-5">
          <div className="bg-brand-50 h-3 w-40 rounded" />
          <div className="bg-brand-100 h-5 w-4/5 rounded" />
          <div className="bg-brand-50 h-3 w-1/2 rounded" />
          <div className="bg-brand-50 h-3 w-full rounded" />
        </div>
      ))}
    </div>
  )
}
