/** Home: search first, then what's new, where to browse, the data offer, and the blog. */
import { ArrowRight, BookOpen, Code2, Database, FileUp, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { MoreLink, SectionTitle } from '~/components/public/bits'
import { PreprintCard, PreprintListSkeleton } from '~/components/public/PreprintCard'
import { formatDate } from '~/components/ui'
import { formatNumber, stripHtml, useBlog, useSearch, useStats } from '~/lib/catalog'

function Hero() {
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const { data: s } = useStats()
  return (
    <section className="relative overflow-hidden bg-brand-900 text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '28px 28px' }}
      />
      <div className="page relative py-14 sm:py-20">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-400" aria-hidden="true" />
            The preprint server for the psychological sciences
          </p>
          <h1 className="mt-5 text-4xl leading-[1.1] text-white sm:text-5xl">Psychology research, openly shared.</h1>
          <p className="mt-4 max-w-2xl text-lg text-brand-100">
            PsyArXiv is a free, community-led service run by the Society for the Improvement of Psychological Science.
            Every submission is checked by a volunteer moderator before it goes live.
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
              <Search className="ml-3 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
              <label htmlFor="home-q" className="sr-only">
                Search preprints
              </label>
              <input
                id="home-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search titles, abstracts, authors and keywords"
                className="w-full min-w-0 bg-transparent py-2 text-base text-ink placeholder:text-muted focus:outline-none"
              />
              <button type="submit" className="shrink-0 rounded-full bg-accent-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-600">
                Search
              </button>
            </div>
          </form>
          <p className="mt-3 text-sm text-brand-100">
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
                  <dt className="text-sm text-brand-100">{l}</dt>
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
  const recent = useSearch('sort=newest&per_page=6')
  const { data: stats } = useStats()
  const blog = useBlog()

  return (
    <>
      <Hero />
      <div className="page space-y-16 py-14">
        <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
          <section>
            <SectionTitle title="Recently posted" action={<MoreLink to="/search?sort=newest">Browse all</MoreLink>} />
            <div className="card px-5 py-5">
              {recent.data ? recent.data.results.map((p) => <PreprintCard key={p.id} p={p} showSnippet={false} />) : <PreprintListSkeleton rows={4} />}
            </div>
          </section>
          <div className="space-y-4">
            <div className="card p-5">
              <FileUp className="h-6 w-6 text-accent-500" aria-hidden="true" />
              <h2 className="mt-2 text-xl">Share your work</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Post a preprint, a postprint or a registered report. Free to submit and to read. Moderators usually decide
                within 24 to 72 hours.
              </p>
              <Link to="/submit" className="btn btn-accent mt-4 w-full">
                Submit a preprint
              </Link>
            </div>
            <div className="card p-5">
              <Database className="h-6 w-6 text-brand-500" aria-hidden="true" />
              <h2 className="mt-2 text-xl">For metascientists</h2>
              <p className="mt-1 text-sm text-ink-soft">
                The whole catalog through an open API with no key, Boolean search and exports, plus yearly bulk downloads.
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
            <SectionTitle title="Browse by subject" action={<MoreLink to="/subjects">All subjects</MoreLink>} />
            <ul className="columns-1 gap-x-10 sm:columns-2 lg:columns-3">
              {stats.topSubjects.map((s) => (
                <li key={s.id} className="mb-1 break-inside-avoid">
                  <Link to={`/subjects/${s.id}`} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-ink hover:text-brand-700">
                    <span className="font-serif">{s.name}</span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">{formatNumber(s.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {blog.data?.length ? (
          <section>
            <SectionTitle title="News and updates" subtitle="From the PsyArXiv blog" action={<MoreLink to="/blog">All posts</MoreLink>} />
            <div className="grid gap-5 md:grid-cols-3">
              {blog.data.slice(0, 3).map((post) => (
                <Link key={post.slug} to={`/blog/${post.slug}`} className="card group block p-5 hover:border-brand-300">
                  <div className="flex items-center gap-1.5 text-xs text-muted">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> {formatDate(post.date)}
                  </div>
                  <h3 className="mt-2 text-lg leading-snug group-hover:text-brand-700">{stripHtml(post.title)}</h3>
                  <p className="mt-2 line-clamp-3 text-sm text-ink-soft">{stripHtml(post.excerpt ?? post.html).slice(0, 220)}</p>
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-600">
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
