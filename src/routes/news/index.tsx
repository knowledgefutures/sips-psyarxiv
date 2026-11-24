/**
 * PsyArXiv news, the old blog carried over from blog.psyarxiv.com into the same site. A dated list in
 * year groups divided by rules, deliberately not cards: cards are how the site shows preprints.
 */
import { Link } from 'react-router'

import { ErrorNote, formatDate, Loading, Page, PageHeader } from '~/components/ui'
import { postTags, stripHtml, useBlog, type BlogPost } from '~/lib/catalog'

export default function BlogIndex() {
  const { data, error, isLoading } = useBlog()
  const years = new Map<string, BlogPost[]>()
  for (const p of data ?? []) {
    const y = p.date.slice(0, 4)
    years.set(y, [...(years.get(y) ?? []), p])
  }
  return (
    <Page width="reading">
      <PageHeader
        title="News and updates"
        subtitle="Announcements and policy from the PsyArXiv team, carried over from blog.psyarxiv.com."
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
              {posts.map((post) => {
                const tags = postTags(post)
                return (
                  <li
                    key={post.slug}
                    className="grid gap-1 py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-6"
                  >
                    <time dateTime={post.date} className="text-muted pt-1 text-sm tabular-nums">
                      {formatDate(post.date)}
                    </time>
                    <div>
                      <h3 className="text-xl leading-snug">
                        <Link
                          to={`/news/${post.slug}`}
                          className="text-ink hover:text-brand-700 hover:underline"
                        >
                          {stripHtml(post.title)}
                        </Link>
                      </h3>
                      <p className="text-ink-soft mt-1.5 line-clamp-2 text-sm leading-relaxed">
                        {stripHtml(post.excerpt ?? post.html).slice(0, 280)}
                      </p>
                      <p className="text-muted mt-2 text-xs">
                        {[post.authorName, ...tags.slice(0, 3)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </Page>
  )
}
