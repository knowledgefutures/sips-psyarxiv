/**
 * The home page: a dark band with search and the catalog numbers, then the newest preprints,
 * top subjects, news, and ways in for authors and data users.
 */
import { Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { MoreLink, SectionTitle } from '~/components/public/bits'
import { PreprintCard, PreprintListSkeleton } from '~/components/public/PreprintCard'
import { formatDate } from '~/components/ui'
import { formatNumber, useSearch, useStats } from '~/lib/catalog'
import { useNewsList } from '~/lib/news'
import type { NewsSummary } from '~/shared/news'
import { HOME_RECENT_QUERY } from '~/shared/preload'

function useHome() {
  const recent = useSearch(HOME_RECENT_QUERY)
  const { data: stats } = useStats()
  const news = useNewsList()
  return {
    recent: recent.data?.results ?? null,
    recentError: recent.isError,
    stats,
    news: news.data ?? null,
  }
}

function useSearchSubmit() {
  const navigate = useNavigate()
  return (q: string) => navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search')
}

function SearchForm({
  id,
  className,
  inputClass,
  buttonClass,
  buttonLabel = 'Search',
  icon = true,
  placeholder = 'Search titles, abstracts, authors, and keywords',
}: {
  id: string
  className: string
  inputClass: string
  buttonClass: string
  buttonLabel?: ReactNode
  icon?: boolean
  placeholder?: string
}) {
  const [q, setQ] = useState('')
  const submit = useSearchSubmit()
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        submit(q)
      }}
      className={className}
    >
      {icon ? <Search className="ml-3 h-5 w-5 shrink-0 opacity-60" aria-hidden="true" /> : null}
      <label htmlFor={id} className="sr-only">
        Search preprints
      </label>
      <input
        id={id}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className={inputClass}
      />
      <button type="submit" className={buttonClass}>
        {buttonLabel}
      </button>
    </form>
  )
}

function NewsTeaser({ post }: { post: NewsSummary }) {
  return (
    <Link to={`/news/${post.slug}`} className="group block">
      <div className="text-muted text-xs">{formatDate(post.publishedAt)}</div>
      <div className="group-hover:text-brand-700 text-ink mt-1 font-serif text-lg leading-snug">
        {post.title}
      </div>
      <p className="text-ink-soft mt-1 line-clamp-2 text-sm">{post.excerpt}</p>
    </Link>
  )
}

function ClassicHome() {
  const { recent, recentError, stats, news } = useHome()
  return (
    <>
      <section className="bg-brand-900 relative overflow-hidden text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="page relative py-8 sm:py-14">
          <div className="max-w-3xl">
            <h1 className="text-4xl leading-[1.1] text-white sm:text-5xl">
              Psychology research,
              <br />
              openly shared.
            </h1>
            <p className="text-brand-100 mt-4 max-w-2xl text-lg">
              PsyArXiv is a free preprint service for psychology, operated by the Society for the
              Improvement of Psychological Science. All submissions are reviewed by a volunteer
              moderator before they are posted.
            </p>
            <SearchForm
              id="home-q"
              className="mt-6 flex max-w-2xl items-center gap-2 rounded-[calc(var(--radius-button)*2)] bg-white p-1.5 shadow-lg"
              inputClass="w-full min-w-0 bg-transparent py-2 text-base text-ink placeholder:text-muted focus:outline-none"
              buttonClass="btn btn-accent shrink-0"
            />
          </div>
        </div>
      </section>
      <div className="page space-y-16 py-14">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_20rem]">
          <section>
            <SectionTitle
              title="Recently posted"
              action={<MoreLink to="/search?sort=newest">See all recent preprints</MoreLink>}
            />
            <div className="card px-5 py-5">
              {recent ? (
                recent.map((p) => <PreprintCard key={p.id} p={p} showSnippet={false} />)
              ) : recentError ? (
                <p className="text-ink-soft text-sm">
                  Recent preprints could not be loaded. Reload the page to try again.
                </p>
              ) : (
                <PreprintListSkeleton rows={4} />
              )}
            </div>
          </section>
          <div className="space-y-4">
            <SubmitCard />
            <DataCard stats={stats} />
          </div>
        </div>
        <SubjectColumns stats={stats} />
        {news?.length ? (
          <section>
            <SectionTitle
              title="News and updates"
              action={<MoreLink to="/news">All posts</MoreLink>}
            />
            <div className="grid gap-5 md:grid-cols-3">
              {news.slice(0, 3).map((post) => (
                <div key={post.slug} className="card p-5">
                  <NewsTeaser post={post} />
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </>
  )
}

/**
 * For authors. The Submit button lives in the header, so this card points
 * at what an author asks next: how moderation works and where their preprints are.
 */
function SubmitCard() {
  return (
    <div className="card p-5">
      <h2 className="text-xl">For authors</h2>
      <p className="text-ink-soft mt-1 text-sm">
        A volunteer moderator reviews each submission, usually within 72 hours.
      </p>
      <ul className="mt-3 space-y-1.5 text-sm">
        <li>
          <Link to="/submit" className="link">
            Submit a preprint
          </Link>
        </li>
        <li>
          <Link to="/about/workflow" className="link">
            How moderation works
          </Link>
        </li>
        <li>
          <Link to="/my" className="link">
            My preprints
          </Link>
        </li>
      </ul>
    </div>
  )
}

/** The catalog in two numbers, with the ways into the data (smaller than before). */
function DataCard({ stats }: { stats: ReturnType<typeof useStats>['data'] }) {
  return (
    <div className="card p-5">
      <h2 className="text-xl">Data and statistics</h2>
      {stats ? (
        <dl className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <dt className="text-muted text-xs">Preprints</dt>
            <dd className="text-ink text-lg tabular-nums">
              {formatNumber(stats.totals.published)}
            </dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Posted in the last year</dt>
            <dd className="text-ink text-lg tabular-nums">{formatNumber(stats.totals.pastYear)}</dd>
          </div>
        </dl>
      ) : null}
      <ul className="mt-3 space-y-1.5 text-sm">
        <li>
          <Link to="/stats" className="link">
            Statistics
          </Link>
        </li>
        <li>
          <Link to="/api" className="link">
            Open API and bulk downloads
          </Link>
        </li>
      </ul>
    </div>
  )
}

function SubjectColumns({ stats }: { stats: ReturnType<typeof useStats>['data'] }) {
  if (!stats?.topSubjects.length) return null
  return (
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
  )
}

// --- Editorial ------------------------------------------------------------------

export default ClassicHome
