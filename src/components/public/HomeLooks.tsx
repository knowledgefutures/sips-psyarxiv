/**
 * The home page, once per layout look (src/lib/look.ts). The same data — the catalog numbers,
 * the newest preprints, top subjects, the blog — arranged six ways, so the style tool's looks
 * are real alternatives for the client to react to, not recolourings:
 *
 *   classic    dark band with a dotted texture, search, numbers; cards below
 *   editorial  a journal front page: centred masthead headline, numbered latest list, rules
 *   minimal    big tight headline, bordered search, a flat grid of cards
 *   bright     a rounded colour panel with shapes and topic chips; rounded cards and tiles
 *   humanist   split hero with the newest preprint featured; a reading column and a sidebar
 *   archive    no hero: search and a figures table, then dense tables
 */
import { ArrowRight, BookOpen, Code2, Database, FileUp, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { MoreLink, SectionTitle } from '~/components/public/bits'
import { PreprintCard, PreprintListSkeleton } from '~/components/public/PreprintCard'
import { formatDate } from '~/components/ui'
import {
  formatNumber,
  stripHtml,
  useBlog,
  useSearch,
  useStats,
  type PreprintSummary,
} from '~/lib/catalog'
import { HOME_RECENT_QUERY } from '~/shared/preload'

// --- Shared --------------------------------------------------------------------

function useHome() {
  const recent = useSearch(HOME_RECENT_QUERY)
  const { data: stats } = useStats()
  const blog = useBlog()
  return { recent: recent.data?.results ?? null, stats, blog: blog.data ?? null }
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
  placeholder = 'Search titles, abstracts, authors and keywords',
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

function SyntaxHint({ className = '' }: { className?: string }) {
  return (
    <p className={`text-sm ${className}`}>
      AND, OR, NOT, "exact phrases" and field searches.{' '}
      <Link to="/help/search" className="underline">
        Search syntax
      </Link>
    </p>
  )
}

function figures(stats: ReturnType<typeof useStats>['data']) {
  if (!stats) return null
  return [
    { label: 'Preprints', value: stats.totals.published },
    { label: 'Authors', value: stats.totals.authors },
    { label: 'With open data', value: stats.totals.withData },
    { label: 'Preregistered', value: stats.totals.withPrereg },
  ]
}

function authorsLine(p: PreprintSummary, max = 3): string {
  const names = p.authors.slice(0, max).map((a) => a.name)
  const more = p.authorCount - names.length
  return names.join(', ') + (more > 0 ? ` and ${more} more` : '')
}

function BlogTeaser({
  post,
}: {
  post: { slug: string; title: string; date: string; excerpt: string | null; html: string }
}) {
  return (
    <Link to={`/blog/${post.slug}`} className="group block">
      <div className="text-muted text-xs">{formatDate(post.date)}</div>
      <div className="group-hover:text-brand-700 text-ink mt-1 font-serif text-lg leading-snug">
        {stripHtml(post.title)}
      </div>
      <p className="text-ink-soft mt-1 line-clamp-2 text-sm">
        {stripHtml(post.excerpt ?? post.html).slice(0, 180)}
      </p>
    </Link>
  )
}

// --- Classic ---------------------------------------------------------------------

function ClassicHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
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
            <SearchForm
              id="home-q"
              className="mt-8 flex max-w-2xl items-center gap-2 rounded-full bg-white p-1.5 shadow-lg"
              inputClass="w-full min-w-0 bg-transparent py-2 text-base text-ink placeholder:text-muted focus:outline-none"
              buttonClass="bg-accent-500 hover:bg-accent-600 shrink-0 rounded-full px-5 py-2.5 text-sm font-semibold text-white"
            />
            <SyntaxHint className="text-brand-100 mt-3" />
            {f ? (
              <dl className="mt-10 grid grid-cols-2 gap-6 sm:grid-cols-4">
                {f.map((x) => (
                  <div key={x.label}>
                    <dt className="text-brand-100 text-sm">{x.label}</dt>
                    <dd className="font-serif text-3xl text-white tabular-nums">
                      {formatNumber(x.value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>
      </section>
      <div className="page space-y-16 py-14">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_20rem]">
          <section>
            <SectionTitle
              title="Recently posted"
              action={<MoreLink to="/search?sort=newest">Browse all</MoreLink>}
            />
            <div className="card px-5 py-5">
              {recent ? (
                recent.map((p) => <PreprintCard key={p.id} p={p} showSnippet={false} />)
              ) : (
                <PreprintListSkeleton rows={4} />
              )}
            </div>
          </section>
          <div className="space-y-4">
            <SubmitCard />
            <DataCard />
          </div>
        </div>
        <SubjectColumns stats={stats} />
        {blog?.length ? (
          <section>
            <SectionTitle
              title="News and updates"
              subtitle="From the PsyArXiv blog"
              action={<MoreLink to="/blog">All posts</MoreLink>}
            />
            <div className="grid gap-5 md:grid-cols-3">
              {blog.slice(0, 3).map((post) => (
                <div key={post.slug} className="card p-5">
                  <BlogTeaser post={post} />
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </>
  )
}

function SubmitCard() {
  return (
    <div className="card p-5">
      <FileUp className="text-accent-500 h-6 w-6" aria-hidden="true" />
      <h2 className="mt-2 text-xl">Share your work</h2>
      <p className="text-ink-soft mt-1 text-sm">
        Post a preprint, a postprint or a registered report. Free to submit and to read. Moderators
        usually decide within 24 to 72 hours.
      </p>
      <Link to="/submit" className="btn btn-accent mt-4 w-full">
        Submit a preprint
      </Link>
    </div>
  )
}

function DataCard() {
  return (
    <div className="card p-5">
      <Database className="text-brand-500 h-6 w-6" aria-hidden="true" />
      <h2 className="mt-2 text-xl">For metascientists</h2>
      <p className="text-ink-soft mt-1 text-sm">
        The whole catalog through an open API with no key, Boolean search and exports, plus yearly
        bulk downloads.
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

function EditorialHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
  return (
    <>
      <section className="border-line border-b">
        <div className="page max-w-4xl py-14 text-center sm:py-20">
          <p className="text-accent-600 text-xs font-semibold tracking-[0.25em] uppercase">
            The preprint server for the psychological sciences
          </p>
          <h1 className="mx-auto mt-6 max-w-3xl text-5xl leading-[1.05] sm:text-7xl">
            Psychology research, openly shared.
          </h1>
          <p className="text-ink-soft mx-auto mt-6 max-w-2xl font-serif text-xl italic">
            A free, community-led service of the Society for the Improvement of Psychological
            Science — every submission read by a volunteer moderator before it goes live.
          </p>
          <SearchForm
            id="home-q"
            icon={false}
            className="border-ink mx-auto mt-10 flex max-w-xl items-center gap-3 border-b-2"
            inputClass="w-full min-w-0 bg-transparent py-3 text-center font-serif text-lg text-ink placeholder:text-muted placeholder:italic focus:outline-none"
            buttonClass="text-ink hover:text-accent-600 shrink-0 py-3 text-xs font-semibold tracking-[0.2em] uppercase"
            placeholder="Search the archive"
          />
          {f ? (
            <p className="text-muted mt-8 text-xs tracking-[0.2em] uppercase">
              {f.map((x, i) => (
                <span key={x.label}>
                  {i ? <span aria-hidden="true"> · </span> : null}
                  <span className="text-ink tabular-nums">{formatNumber(x.value)}</span> {x.label}
                </span>
              ))}
            </p>
          ) : null}
        </div>
      </section>
      <div className="page grid gap-12 py-14 lg:grid-cols-[1fr_18rem]">
        <section aria-labelledby="latest">
          <SectionTitle
            id="latest"
            title="Latest preprints"
            action={<MoreLink to="/search?sort=newest">All new work</MoreLink>}
          />
          {recent ? (
            <ol className="divide-line divide-y">
              {recent.map((p, i) => (
                <li key={p.id} className="flex gap-6 py-6 first:pt-0">
                  <span
                    aria-hidden="true"
                    className="text-accent-600 font-serif text-4xl leading-none tabular-nums"
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <div className="text-muted text-xs tracking-widest uppercase">
                      {p.subjects[0]?.name ?? 'Preprint'}
                    </div>
                    <Link
                      to={`/preprint/${p.id}`}
                      className="hover:text-accent-700 text-ink mt-1 block font-serif text-2xl leading-snug"
                    >
                      {p.title}
                    </Link>
                    <div className="text-ink-soft mt-2 font-serif italic">{authorsLine(p)}</div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <PreprintListSkeleton rows={4} />
          )}
        </section>
        <aside className="space-y-10">
          <div className="border-ink border-t-2 pt-4">
            <h2 className="text-xl">Contribute</h2>
            <p className="text-ink-soft mt-2 font-serif">
              Post a preprint, postprint or registered report. Free to submit and to read; moderated
              within 24 to 72 hours.
            </p>
            <Link
              to="/submit"
              className="text-accent-700 mt-3 inline-flex items-center gap-1 text-sm font-semibold tracking-widest uppercase"
            >
              Submit <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="border-ink border-t-2 pt-4">
            <h2 className="text-xl">For metascientists</h2>
            <p className="text-ink-soft mt-2 font-serif">
              The whole catalog through an open API, exports and yearly bulk files.
            </p>
            <Link
              to="/api"
              className="text-accent-700 mt-3 inline-flex items-center gap-1 text-sm font-semibold tracking-widest uppercase"
            >
              API and data <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          {blog?.length ? (
            <div className="border-ink border-t-2 pt-4">
              <h2 className="text-xl">From the blog</h2>
              <div className="divide-line mt-2 divide-y">
                {blog.slice(0, 3).map((post) => (
                  <div key={post.slug} className="py-4">
                    <BlogTeaser post={post} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
      {stats?.topSubjects.length ? (
        <section className="border-line border-t">
          <div className="page max-w-4xl py-12 text-center">
            <h2 className="text-muted text-xs font-semibold tracking-[0.25em] uppercase">
              Subjects
            </h2>
            <p className="mt-4 font-serif text-xl leading-relaxed">
              {stats.topSubjects.map((s, i) => (
                <span key={s.id}>
                  {i ? <span className="text-muted"> · </span> : null}
                  <Link to={`/subjects/${s.id}`} className="hover:text-accent-700 text-ink">
                    {s.name}
                  </Link>
                </span>
              ))}
            </p>
          </div>
        </section>
      ) : null}
    </>
  )
}

// --- Minimal --------------------------------------------------------------------

function MinimalHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
  return (
    <>
      <section className="page pt-16 pb-12 sm:pt-24">
        <h1 className="max-w-4xl text-5xl leading-[1.02] sm:text-7xl">
          Psychology preprints.
          <br />
          <span className="text-muted">Open, moderated, free.</span>
        </h1>
        <SearchForm
          id="home-q"
          className="border-line focus-within:border-ink bg-surface mt-10 flex max-w-2xl items-center gap-2 border p-1.5"
          inputClass="w-full min-w-0 bg-transparent py-2 text-base text-ink placeholder:text-muted focus:outline-none"
          buttonClass="btn btn-primary shrink-0"
        />
        <SyntaxHint className="text-muted mt-3" />
        {f ? (
          <dl className="sm:divide-line border-line mt-14 grid grid-cols-2 gap-x-6 border-y sm:grid-cols-4 sm:gap-x-0 sm:divide-x">
            {f.map((x) => (
              <div
                key={x.label}
                className="border-line py-5 not-last:border-b sm:border-b-0 sm:px-5 sm:first:pl-0 [&:nth-child(3)]:border-b-0"
              >
                <dt className="text-muted text-xs font-medium tracking-wide uppercase">
                  {x.label}
                </dt>
                <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
                  {formatNumber(x.value)}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>
      <div className="page space-y-16 pb-20">
        <section>
          <SectionTitle
            title="Recent"
            action={<MoreLink to="/search?sort=newest">View all</MoreLink>}
          />
          {recent ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {recent.map((p) => (
                <Link
                  key={p.id}
                  to={`/preprint/${p.id}`}
                  className="border-line hover:border-ink group bg-surface flex flex-col border p-5"
                >
                  <span className="text-muted text-xs">{formatDate(p.firstPostedAt)}</span>
                  <span className="text-ink mt-2 line-clamp-3 text-base leading-snug font-semibold">
                    {p.title}
                  </span>
                  <span className="text-muted mt-auto pt-4 text-sm">{authorsLine(p, 2)}</span>
                </Link>
              ))}
            </div>
          ) : (
            <PreprintListSkeleton rows={3} />
          )}
        </section>
        <div className="grid gap-4 md:grid-cols-2">
          <Link
            to="/submit"
            className="border-line hover:border-ink bg-surface flex items-center justify-between border p-6"
          >
            <span>
              <span className="block text-lg font-semibold">Submit a preprint</span>
              <span className="text-muted text-sm">Free. Moderated within 24–72 hours.</span>
            </span>
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
          <Link
            to="/api"
            className="border-line hover:border-ink bg-surface flex items-center justify-between border p-6"
          >
            <span>
              <span className="block text-lg font-semibold">API and bulk data</span>
              <span className="text-muted text-sm">
                No key. Boolean search, exports, yearly dumps.
              </span>
            </span>
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
        {stats?.topSubjects.length ? (
          <section>
            <SectionTitle title="Subjects" action={<MoreLink to="/subjects">All</MoreLink>} />
            <div className="flex flex-wrap gap-2">
              {stats.topSubjects.map((s) => (
                <Link
                  key={s.id}
                  to={`/subjects/${s.id}`}
                  className="border-line hover:border-ink bg-surface border px-3 py-1.5 text-sm"
                >
                  {s.name} <span className="text-muted tabular-nums">{formatNumber(s.count)}</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
        {blog?.length ? (
          <section>
            <SectionTitle title="Updates" action={<MoreLink to="/blog">Blog</MoreLink>} />
            <ul className="divide-line border-line divide-y border-y">
              {blog.slice(0, 4).map((post) => (
                <li key={post.slug}>
                  <Link
                    to={`/blog/${post.slug}`}
                    className="hover:bg-paper flex items-baseline justify-between gap-6 py-3"
                  >
                    <span className="text-ink font-medium">{stripHtml(post.title)}</span>
                    <span className="text-muted shrink-0 text-sm tabular-nums">
                      {formatDate(post.date)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  )
}

// --- Open science (bright) --------------------------------------------------------

function BrightHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
  return (
    <>
      <section className="page pt-8">
        <div
          className="bg-brand-600 relative overflow-hidden px-6 py-14 text-white sm:px-12 sm:py-20"
          style={{ borderRadius: 'calc(var(--radius-unit) * 10)' }}
        >
          <div
            aria-hidden="true"
            className="bg-accent-500 pointer-events-none absolute -top-16 -right-10 hidden h-64 w-64 rounded-full opacity-90 sm:block"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-40 -bottom-24 hidden h-56 w-56 rounded-full bg-white/15 sm:block"
          />
          <div
            aria-hidden="true"
            className="bg-brand-400 pointer-events-none absolute top-10 right-72 hidden h-16 w-16 rounded-full opacity-70 lg:block"
          />
          <div className="relative max-w-2xl">
            <h1 className="text-4xl leading-tight text-white sm:text-6xl">
              Share psychology research with everyone.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-white/90">
              Free to post, free to read, checked by volunteer moderators. Run by the community, for
              the community.
            </p>
            <SearchForm
              id="home-q"
              className="text-ink mt-8 flex max-w-xl items-center gap-2 rounded-full bg-white p-1.5 shadow-xl"
              inputClass="w-full min-w-0 bg-transparent py-2.5 text-base text-ink placeholder:text-muted focus:outline-none"
              buttonClass="btn btn-accent shrink-0"
              placeholder="What are you curious about?"
            />
            {stats?.topSubjects.length ? (
              <div className="mt-5 flex flex-wrap gap-2">
                {stats.topSubjects.slice(0, 6).map((s) => (
                  <Link
                    key={s.id}
                    to={`/subjects/${s.id}`}
                    className="rounded-full bg-white/15 px-3 py-1 text-sm font-medium text-white hover:bg-white/25"
                  >
                    {s.name}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        {f ? (
          <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {f.map((x, i) => (
              <div key={x.label} className="card p-5 text-center">
                <dd
                  className={`text-3xl font-bold tabular-nums ${i % 2 ? 'text-accent-600' : 'text-brand-600'}`}
                >
                  {formatNumber(x.value)}
                </dd>
                <dt className="text-ink-soft mt-1 text-sm font-medium">{x.label}</dt>
              </div>
            ))}
          </dl>
        ) : null}
      </section>
      <div className="page space-y-16 py-14">
        <section>
          <SectionTitle
            title="Fresh from the community"
            action={<MoreLink to="/search?sort=newest">See everything new</MoreLink>}
          />
          {recent ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {recent.map((p) => (
                <Link
                  key={p.id}
                  to={`/preprint/${p.id}`}
                  className="card group flex flex-col p-5 transition hover:-translate-y-0.5"
                >
                  {p.subjects[0] ? (
                    <span className="bg-brand-50 text-brand-700 self-start rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      {p.subjects[0].name}
                    </span>
                  ) : null}
                  <span className="group-hover:text-brand-700 text-ink mt-3 line-clamp-3 text-lg leading-snug font-bold">
                    {p.title}
                  </span>
                  <span className="text-ink-soft mt-auto pt-4 text-sm">{authorsLine(p, 2)}</span>
                </Link>
              ))}
            </div>
          ) : (
            <PreprintListSkeleton rows={3} />
          )}
        </section>
        <div className="grid gap-5 md:grid-cols-2">
          <Link
            to="/submit"
            className="bg-accent-500 hover:bg-accent-600 flex items-center gap-5 p-7 text-white"
            style={{ borderRadius: 'calc(var(--radius-unit) * 6)' }}
          >
            <FileUp className="h-10 w-10 shrink-0" aria-hidden="true" />
            <span>
              <span className="block text-2xl font-bold">Post your preprint</span>
              <span className="text-white/90">Free, moderated in 24–72 hours</span>
            </span>
          </Link>
          <Link
            to="/api"
            className="bg-brand-600 hover:bg-brand-700 flex items-center gap-5 p-7 text-white"
            style={{ borderRadius: 'calc(var(--radius-unit) * 6)' }}
          >
            <Database className="h-10 w-10 shrink-0" aria-hidden="true" />
            <span>
              <span className="block text-2xl font-bold">Open data for research</span>
              <span className="text-white/90">API, exports and bulk downloads</span>
            </span>
          </Link>
        </div>
        {blog?.length ? (
          <section>
            <SectionTitle title="News" action={<MoreLink to="/blog">All posts</MoreLink>} />
            <div className="grid gap-5 md:grid-cols-3">
              {blog.slice(0, 3).map((post) => (
                <div key={post.slug} className="card p-5">
                  <BlogTeaser post={post} />
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </>
  )
}

// --- Humanist ---------------------------------------------------------------------

function HumanistHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
  const featured = recent?.[0]
  return (
    <>
      <section className="page grid items-center gap-12 py-16 lg:grid-cols-[1.1fr_1fr] lg:py-24">
        <div>
          <p className="text-accent-600 font-serif text-lg italic">
            A home for psychological science
          </p>
          <h1 className="mt-3 text-5xl leading-[1.08] sm:text-6xl">
            Ideas in psychology, shared early and openly.
          </h1>
          <p className="text-ink-soft mt-5 max-w-xl text-lg">
            PsyArXiv is run by the Society for the Improvement of Psychological Science. Every
            preprint is read by a volunteer moderator before it appears.
          </p>
          <SearchForm
            id="home-q"
            className="border-line bg-surface mt-8 flex max-w-xl items-center gap-2 border p-1.5 shadow-sm"
            inputClass="w-full min-w-0 bg-transparent py-2 text-base text-ink placeholder:text-muted focus:outline-none"
            buttonClass="btn btn-primary shrink-0"
          />
          <SyntaxHint className="text-muted mt-3" />
        </div>
        {featured ? (
          <Link
            to={`/preprint/${featured.id}`}
            className="card border-accent-500 group block border-l-4 p-7"
          >
            <div className="text-accent-600 text-xs font-semibold tracking-widest uppercase">
              Newest preprint
            </div>
            <div className="group-hover:text-brand-700 text-ink mt-3 font-serif text-2xl leading-snug">
              {featured.title}
            </div>
            <div className="text-ink-soft mt-3 text-sm">{authorsLine(featured)}</div>
            {featured.abstract ? (
              <p className="text-ink-soft mt-4 line-clamp-5 leading-relaxed">{featured.abstract}</p>
            ) : null}
            <span className="text-brand-600 mt-5 inline-flex items-center gap-1 text-sm font-medium">
              Read the preprint <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Link>
        ) : (
          <div className="card p-7">
            <PreprintListSkeleton rows={1} />
          </div>
        )}
      </section>
      {f ? (
        <div className="bg-brand-50">
          <dl className="page grid grid-cols-2 gap-6 py-8 sm:grid-cols-4">
            {f.map((x) => (
              <div key={x.label}>
                <dd className="text-brand-700 font-serif text-4xl tabular-nums">
                  {formatNumber(x.value)}
                </dd>
                <dt className="text-ink-soft mt-1 text-sm">{x.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <div className="page grid gap-12 py-14 lg:grid-cols-[1fr_20rem]">
        <section>
          <SectionTitle
            title="Recently posted"
            action={<MoreLink to="/search?sort=newest">Browse all</MoreLink>}
          />
          {recent ? (
            recent.slice(1).map((p) => <PreprintCard key={p.id} p={p} />)
          ) : (
            <PreprintListSkeleton rows={4} />
          )}
        </section>
        <aside className="space-y-8">
          <SubmitCard />
          {stats?.topSubjects.length ? (
            <div>
              <h2 className="text-xl">Subjects</h2>
              <ul className="mt-3 space-y-1.5">
                {stats.topSubjects.slice(0, 10).map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`/subjects/${s.id}`}
                      className="hover:text-brand-700 text-ink flex justify-between gap-3"
                    >
                      <span>{s.name}</span>
                      <span className="text-muted tabular-nums">{formatNumber(s.count)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {blog?.length ? (
            <div>
              <h2 className="text-xl">From the blog</h2>
              <div className="mt-3 space-y-5">
                {blog.slice(0, 2).map((post) => (
                  <BlogTeaser key={post.slug} post={post} />
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </>
  )
}

// --- Archive ----------------------------------------------------------------------

function ArchiveHome() {
  const { recent, stats, blog } = useHome()
  const f = figures(stats)
  return (
    <div className="page space-y-12 py-10">
      <section className="border-ink grid gap-8 border-b-2 pb-10 lg:grid-cols-[1fr_22rem]">
        <div>
          <p className="look-mono text-muted text-xs tracking-widest uppercase">
            PsyArXiv · catalog
          </p>
          <h1 className="mt-3 text-3xl leading-tight sm:text-4xl">
            Preprint archive for the psychological sciences
          </h1>
          <SearchForm
            id="home-q"
            icon={false}
            className="border-ink mt-6 flex items-stretch border-2"
            inputClass="w-full min-w-0 bg-surface px-4 py-3 text-base text-ink placeholder:text-muted focus:outline-none"
            buttonClass="bg-ink look-mono shrink-0 px-6 text-sm font-semibold tracking-widest text-white uppercase"
            buttonLabel="Search"
            placeholder='title:"working memory" AND child*'
          />
          <SyntaxHint className="text-muted mt-2" />
        </div>
        {f && stats ? (
          <table className="look-mono w-full self-end text-sm">
            <caption className="sr-only">The catalog in figures</caption>
            <tbody className="divide-line divide-y">
              {[...f, { label: 'Withdrawn', value: stats.totals.withdrawn }].map((x) => (
                <tr key={x.label}>
                  <th scope="row" className="text-ink-soft py-1.5 text-left font-normal">
                    {x.label}
                  </th>
                  <td className="py-1.5 text-right font-semibold tabular-nums">
                    {formatNumber(x.value)}
                  </td>
                </tr>
              ))}
              <tr>
                <th scope="row" className="text-ink-soft py-1.5 text-left font-normal">
                  First posted
                </th>
                <td className="py-1.5 text-right tabular-nums">
                  {stats.totals.firstPosted?.slice(0, 10)}
                </td>
              </tr>
            </tbody>
          </table>
        ) : null}
      </section>
      <section>
        <SectionTitle
          title="Latest additions"
          action={<MoreLink to="/search?sort=newest">All</MoreLink>}
        />
        {recent ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-ink look-mono text-muted border-b text-left text-xs tracking-widest uppercase">
                <th scope="col" className="py-2 pr-4 font-normal">
                  Posted
                </th>
                <th scope="col" className="py-2 pr-4 font-normal">
                  Title
                </th>
                <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                  Authors
                </th>
                <th scope="col" className="hidden py-2 font-normal lg:table-cell">
                  Subject
                </th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {recent.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="look-mono text-ink-soft py-2.5 pr-4 whitespace-nowrap tabular-nums">
                    {p.firstPostedAt?.slice(0, 10)}
                  </td>
                  <td className="py-2.5 pr-4">
                    <Link
                      to={`/preprint/${p.id}`}
                      className="text-ink decoration-line hover:decoration-ink font-medium underline underline-offset-2"
                    >
                      {p.title}
                    </Link>
                  </td>
                  <td className="text-ink-soft hidden py-2.5 pr-4 md:table-cell">
                    {authorsLine(p, 2)}
                  </td>
                  <td className="text-ink-soft hidden py-2.5 lg:table-cell">
                    {p.subjects[0]?.name ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <PreprintListSkeleton rows={4} />
        )}
      </section>
      <div className="grid gap-12 lg:grid-cols-2">
        {stats?.topSubjects.length ? (
          <section>
            <SectionTitle
              title="Subject index"
              action={<MoreLink to="/subjects">Full index</MoreLink>}
            />
            <ul className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2">
              {stats.topSubjects.map((s) => (
                <li key={s.id} className="border-line flex justify-between gap-3 border-b py-1.5">
                  <Link to={`/subjects/${s.id}`} className="text-ink hover:underline">
                    {s.name}
                  </Link>
                  <span className="look-mono text-muted tabular-nums">{formatNumber(s.count)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section>
          <SectionTitle title="Notices" action={<MoreLink to="/blog">Blog</MoreLink>} />
          <ul className="text-sm">
            <li className="border-line flex gap-4 border-b py-1.5">
              <span className="look-mono text-muted w-24 shrink-0">Submit</span>
              <Link to="/submit" className="text-ink hover:underline">
                Post a preprint — free, moderated in 24–72 hours
              </Link>
            </li>
            <li className="border-line flex gap-4 border-b py-1.5">
              <span className="look-mono text-muted w-24 shrink-0">Data</span>
              <Link to="/api" className="text-ink hover:underline">
                API, exports and yearly bulk files
              </Link>
            </li>
            {blog?.slice(0, 4).map((post) => (
              <li key={post.slug} className="border-line flex gap-4 border-b py-1.5">
                <span className="look-mono text-muted w-24 shrink-0 tabular-nums">
                  {post.date.slice(0, 10)}
                </span>
                <Link to={`/blog/${post.slug}`} className="text-ink hover:underline">
                  {stripHtml(post.title)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="text-muted flex items-center gap-2 text-xs">
        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Catalog data is open: every listing
        on this page is available from the API.
      </p>
    </div>
  )
}

export const HOMES = {
  classic: ClassicHome,
  editorial: EditorialHome,
  minimal: MinimalHome,
  bright: BrightHome,
  humanist: HumanistHome,
  archive: ArchiveHome,
} as const
