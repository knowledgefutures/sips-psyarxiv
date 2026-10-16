/** One preprint in a list: search results, author and subject pages, the home page. */
import { Link } from 'react-router'

import { formatDate } from '~/components/ui'
import type { PreprintSummary } from '~/lib/catalog'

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
  return (
    <article className="border-b border-line py-5 first:pt-0 last:border-0">
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        {p.subjects[0] ? (
          <Link
            to={`/subjects/${p.subjects[0].id}`}
            className="font-semibold tracking-wide text-brand-600 uppercase hover:text-brand-700"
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
        <Link to={`/preprint/${p.id}`} className="text-ink hover:text-brand-700">
          {p.title}
        </Link>
      </H>
      <p className="mt-1 text-sm text-ink-soft">
        <AuthorLinks authors={p.authors} total={p.authorCount} />
      </p>
      {showSnippet && (p.snippet || p.abstract) ? (
        p.snippet ? (
          <p
            className="mt-2 line-clamp-3 text-sm text-ink-soft"
            // The API escapes the abstract and adds only <mark>; see catalog/search.ts.
            dangerouslySetInnerHTML={{ __html: p.snippet }}
          />
        ) : (
          <p className="mt-2 line-clamp-2 text-sm text-ink-soft">{p.abstract}</p>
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
        <div key={i} className="animate-pulse space-y-2 border-b border-line pb-5">
          <div className="h-3 w-40 rounded bg-brand-50" />
          <div className="h-5 w-4/5 rounded bg-brand-100" />
          <div className="h-3 w-1/2 rounded bg-brand-50" />
          <div className="h-3 w-full rounded bg-brand-50" />
        </div>
      ))}
    </div>
  )
}
