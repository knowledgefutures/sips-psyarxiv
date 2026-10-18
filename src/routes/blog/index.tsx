/** The PsyArXiv blog, carried over from blog.psyarxiv.com into the same site. */
import { CalendarDays } from 'lucide-react'
import { Link } from 'react-router'

import { ErrorNote, formatDate, Loading, Page, PageHeader } from '~/components/ui'
import { stripHtml, useBlog } from '~/lib/catalog'

export default function BlogIndex() {
  const { data, error, isLoading } = useBlog()
  return (
    <Page width="reading">
      <PageHeader
        title="News and updates"
        subtitle="Announcements and policy from the PsyArXiv team, carried over from blog.psyarxiv.com."
      />
      {isLoading ? <Loading label="Loading posts" rows={4} /> : null}
      {error ? <ErrorNote error={error} /> : null}
      <div className="space-y-5">
        {data?.map((post) => (
          <article key={post.slug} className="card p-5">
            <div className="text-muted flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <time dateTime={post.date}>{formatDate(post.date)}</time>
              </span>
              {post.authorName ? <span>{post.authorName}</span> : null}
            </div>
            <h2 className="mt-2 text-xl">
              <Link to={`/blog/${post.slug}`} className="text-ink hover:text-brand-700">
                {stripHtml(post.title)}
              </Link>
            </h2>
            <p className="text-ink-soft mt-2 line-clamp-3 text-sm">
              {stripHtml(post.excerpt ?? post.html).slice(0, 280)}
            </p>
            {post.tags.length ? (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {post.tags.slice(0, 5).map((t) => (
                  <li key={t} className="badge border-line bg-paper text-muted">
                    {t}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
    </Page>
  )
}
