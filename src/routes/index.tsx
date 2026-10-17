/** Home: search first, then what's new, where to browse, the data offer, and the blog. */
import { ArrowRight, BookOpen, Code2, Database, FileUp, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { MoreLink, SectionTitle } from '~/components/public/bits'
import { PreprintCard, PreprintListSkeleton } from '~/components/public/PreprintCard'
import { formatDate } from '~/components/ui'
import { formatNumber, stripHtml, useBlog, useSearch, useStats } from '~/lib/catalog'
import { HOME_RECENT_QUERY } from '~/shared/preload'

function Hero() {
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const { data: s } = useStats()
  return (
    <section className="bg-brand-900 relative overflow-hidden text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
      />
      <div className="page relative py-14 sm:py-20">
        <div className="max-w-3xl">
          <p className="text-brand-100 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
            <span className="bg-accent-400 h-1.5 w-1.5 rounded-full" aria-hidden="true" />
            The preprint server for the psychological sciences
          </p>
          <h1 className="mt-5 text-4xl leading-[1.1] text-white sm:text-5xl">
            Psychology research, openly shared.
          </h1>
          <p className="text-brand-100 mt-4 max-w-2xl text-lg">
            PsyArXiv is a free, community-led service run by the Society for the Improvement of
            Psychological Science. Every submission is checked by a volunteer moderator before it
            goes live.
          </p>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search')
            }}
            className="mt-8 max-w-2xl"
          >
            <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lg">
              <Search className="text-muted ml-3 h-5 w-5 shrink-0" aria-hidden="true" />
              <label htmlFor="home-q" className="sr-only">
                Search preprints
              </label>
              <input
                id="home-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search titles, abstracts, authors and keywords"
                className="text-ink placeholder:text-muted w-full min-w-0 bg-transparent py-2 text-base focus:outline-none"
              />
              <button
                type="submit"
                className="bg-accent-500 hover:bg-accent-600 shrink-0 rounded-full px-5 py-2.5 text-sm font-semibold text-white"
              >
                Search
              </button>
            </div>
          </form>
          <p className="text-brand-100 mt-3 text-sm">
            Supports AND, OR, NOT, "exact phrases" and field searches.{' '}
            <Link to="/help/search" className="font-medium text-white underline">
              Search syntax
            </Link>
          </p>
          {s ? (
            <dl className="mt-10 grid grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                [formatNumber(s.totals.published), 'Preprints'],
                [formatNumber(s.totals.authors), 'Authors'],
                [formatNumber(s.totals.withData), 'With open data'],
                [formatNumber(s.totals.withPrereg), 'Preregistered'],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="text-brand-100 text-sm">{l}</dt>
                  <dd className="font-serif text-3xl text-white tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
    </section>
  )
}

export default function Home() {
  const recent = useSearch(HOME_RECENT_QUERY)
  const { data: stats } = useStats()
  const blog = useBlog()

  return (
    <>
      <Hero />
      <div className="page space-y-16 py-14">
        <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
          <section>
            <SectionTitle
              title="Recently posted"
              action={<MoreLink to="/search?sort=newest">Browse all</MoreLink>}
            />
            <div className="card px-5 py-5">
              {recent.data ? (
                recent.data.results.map((p) => (
                  <PreprintCard key={p.id} p={p} showSnippet={false} />
                ))
              ) : (
                <PreprintListSkeleton rows={4} />
              )}
            </div>
          </section>
          <div className="space-y-4">
            <div className="card p-5">
              <FileUp className="text-accent-500 h-6 w-6" aria-hidden="true" />
              <h2 className="mt-2 text-xl">Share your work</h2>
              <p className="text-ink-soft mt-1 text-sm">
                Post a preprint, a postprint or a registered report. Free to submit and to read.
                Moderators usually decide within 24 to 72 hours.
              </p>
              <Link to="/submit" className="btn btn-accent mt-4 w-full">
                Submit a preprint
              </Link>
            </div>
            <div className="card p-5">
              <Database className="text-brand-500 h-6 w-6" aria-hidden="true" />
              <h2 className="mt-2 text-xl">For metascientists</h2>
              <p className="text-ink-soft mt-1 text-sm">
                The whole catalog through an open API with no key, Boolean search and exports, plus
                yearly bulk downloads.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to="/api" className="btn btn-secondary btn-sm">
                  <Code2 className="h-3.5 w-3.5" aria-hidden="true" /> API docs
                </Link>
                <Link to="/api#bulk" className="btn btn-secondary btn-sm">
                  Bulk data
                </Link>
                <Link to="/stats" className="btn btn-ghost btn-sm">
                  Statistics
                </Link>
              </div>
            </div>
          </div>
        </div>

        {stats?.topSubjects.length ? (
          <section>
            <SectionTitle
              title="Browse by subject"
              action={<MoreLink to="/subjects">All subjects</MoreLink>}
            />
            <ul className="columns-1 gap-x-10 sm:columns-2 lg:columns-3">
              {stats.topSubjects.map((s) => (
                <li key={s.id} className="mb-1 break-inside-avoid">
                  <Link
                    to={`/subjects/${s.id}`}
                    className="border-line text-ink hover:text-brand-700 flex items-baseline justify-between gap-3 border-b py-2"
                  >
                    <span className="font-serif">{s.name}</span>
                    <span className="text-muted shrink-0 text-xs tabular-nums">
                      {formatNumber(s.count)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {blog.data?.length ? (
          <section>
            <SectionTitle
              title="News and updates"
              subtitle="From the PsyArXiv blog"
              action={<MoreLink to="/blog">All posts</MoreLink>}
            />
            <div className="grid gap-5 md:grid-cols-3">
              {blog.data.slice(0, 3).map((post) => (
                <Link
                  key={post.slug}
                  to={`/blog/${post.slug}`}
                  className="card group hover:border-brand-300 block p-5"
                >
                  <div className="text-muted flex items-center gap-1.5 text-xs">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> {formatDate(post.date)}
                  </div>
                  <h3 className="group-hover:text-brand-700 mt-2 text-lg leading-snug">
                    {stripHtml(post.title)}
                  </h3>
                  <p className="text-ink-soft mt-2 line-clamp-3 text-sm">
                    {stripHtml(post.excerpt ?? post.html).slice(0, 220)}
                  </p>
                  <span className="text-brand-600 mt-3 inline-flex items-center gap-1 text-sm font-medium">
                    Read <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </>
  )
}
