/**
 * PsyArXiv news: posts written under Staff → News, the old blog (blog.psyarxiv.com) among them.
 * A dated list in year groups divided by rules, deliberately not cards: cards are how the site
 * shows preprints.
 */
import { Link } from 'react-router'

import { ErrorNote, formatDate, Loading, Page, PageHeader } from '~/components/ui'
import { useNewsList } from '~/lib/news'
import { newsDate, type NewsSummary } from '~/shared/news'

export default function NewsIndex() {
  const { data, error, isLoading } = useNewsList()
  const years = new Map<string, NewsSummary[]>()
  for (const p of data ?? []) {
    const y = p.publishedAt.slice(0, 4)
    years.set(y, [...(years.get(y) ?? []), p])
  }
  return (
    <Page width="reading">
      <PageHeader
        title="News and updates"
        subtitle="Announcements and policy from the PsyArXiv team."
      />
      {isLoading ? <Loading label="Loading posts" rows={4} /> : null}
      {error ? <ErrorNote error={error} /> : null}
      <div className="mt-8 space-y-10">
        {[...years].map(([year, posts]) => (
          <section key={year} aria-labelledby={`year-${year}`}>
            <h2
              id={`year-${year}`}
              className="text-muted border-line border-b pb-2 font-sans text-sm font-semibold tracking-wide tabular-nums"
            >
              {year}
            </h2>
            <ol className="divide-line divide-y">
              {posts.map((post) => (
                <li
                  key={post.slug}
                  className="grid gap-1 py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-6"
                >
                  <time
                    dateTime={newsDate(post.publishedAt)}
                    className="text-muted pt-1 text-sm tabular-nums"
                  >
                    {formatDate(post.publishedAt)}
                  </time>
                  <div>
                    <h3 className="text-xl leading-snug">
                      <Link
                        to={`/news/${post.slug}`}
                        className="text-ink hover:text-brand-700 hover:underline"
                      >
                        {post.title}
                      </Link>
                    </h3>
                    <p className="text-ink-soft mt-1.5 line-clamp-2 text-sm leading-relaxed">
                      {post.excerpt}
                    </p>
                    <p className="text-muted mt-2 text-xs">
                      {[post.authorName, ...post.tags.slice(0, 3)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </Page>
  )
}
