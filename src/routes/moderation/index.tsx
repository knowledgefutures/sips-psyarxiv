/**
 * The moderation queue. Oldest first by default, with the triage the team asked for: flags for
 * tricky, language and second-opinion cases so hard papers don't silt up (M1, M7), author counts
 * in plain sight (M6), filters by submitter and author count (M8), and a marker when one
 * submitter has several in the queue at once (M11).
 */
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  Flag as FlagIcon,
  Languages,
  Layers,
  Lock,
  UserRound,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { FLAG_STYLE } from '~/components/moderation/flags'
import { RoleGate } from '~/components/moderation/Gate'
import { languageName, LANGUAGES } from '~/components/moderation/languages'
import { ModNav } from '~/components/moderation/ModNav'
import type { Flag, QueueResponse, QueueRow } from '~/components/moderation/types'
import { Empty, ErrorNote, Loading, PageHeader, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

const TABS: { key: string; label: string; params: Record<string, string> }[] = [
  { key: 'all', label: 'All', params: {} },
  { key: 'unflagged', label: 'Unflagged', params: { unflagged: '1' } },
  { key: 'second_opinion', label: 'Second opinion', params: { flag: 'second_opinion' } },
  { key: 'tricky', label: 'Tricky', params: { flag: 'tricky' } },
  { key: 'language', label: 'Language', params: { flag: 'language' } },
  { key: 'spam', label: 'Possible spam', params: { flag: 'spam' } },
  { key: 'versions', label: 'New versions', params: { type: 'version' } },
]

function accountAge(since: string | null): { text: string; fresh: boolean } {
  if (!since) return { text: 'unknown', fresh: false }
  const days = (Date.now() - new Date(since.replace(' ', 'T') + 'Z').getTime()) / 86_400_000
  return { text: timeAgo(since).replace(' ago', ''), fresh: days < 14 }
}

function Row({ r }: { r: QueueRow }) {
  const age = accountAge(r.submitterSince)
  const solo = r.authorCount === 1
  return (
    <li>
      <Link
        to={`/moderation/${r.id}`}
        className="card hover:border-brand-300 focus-visible:border-brand-400 block px-4 py-3 transition-colors"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {r.preprintId ? (
                <span className="badge border-brand-200 bg-brand-50 text-brand-700">
                  <Layers className="h-3 w-3" aria-hidden="true" /> Version {r.version ?? '?'}
                </span>
              ) : null}
              {r.language !== 'en' ? (
                <span className="badge border-sky-300 bg-sky-50 text-sky-900">
                  <Languages className="h-3 w-3" aria-hidden="true" /> {languageName(r.language)}
                </span>
              ) : null}
              {r.flags.map((f) => (
                <span key={f.id} className={`badge ${FLAG_STYLE[f.kind].tone}`}>
                  <FlagIcon className="h-3 w-3" aria-hidden="true" /> {FLAG_STYLE[f.kind].label}
                  {f.value ? ` · ${f.value.toUpperCase()}` : ''}
                </span>
              ))}
            </div>
            <div className="text-ink mt-1 font-serif text-lg leading-snug">
              {r.title || '(untitled)'}
            </div>
            <div className="text-ink-soft mt-1 flex items-start gap-1.5 text-sm">
              {solo ? (
                <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              ) : (
                <Users className="text-muted mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                <span className={`font-medium ${solo ? 'text-amber-800' : 'text-ink'}`}>
                  {solo ? 'Solo author' : `${r.authorCount} authors`}
                </span>
                {': '}
                {r.authorNames.join(', ')}
                {r.authorCount > r.authorNames.length
                  ? `, +${r.authorCount - r.authorNames.length} more`
                  : ''}
              </span>
            </div>
          </div>
          <div className="text-muted shrink-0 text-right text-xs">
            <div>Submitted {timeAgo(r.submittedAt)}</div>
            <div className="mt-0.5">
              by {r.submitterName ?? 'unknown'} ·{' '}
              <span className={age.fresh ? 'text-accent-700 font-semibold' : ''}>
                account {age.text}
              </span>
            </div>
            {r.otherPending ? (
              <div className="mt-0.5 font-medium text-amber-800">
                +{r.otherPending} more from this submitter
              </div>
            ) : null}
            {r.claimLive && r.claimedByName ? (
              <div className="text-ink-soft mt-0.5 inline-flex items-center gap-1">
                <Lock className="h-3 w-3" aria-hidden="true" /> {r.claimedByName} has it open
              </div>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  )
}

function QueuePage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const tabKey = params.get('tab') ?? 'all'
  const tab = TABS.find((t) => t.key === tabKey) ?? TABS[0]!
  const [text, setText] = useState(params.get('q') ?? '')

  const query = useMemo(() => {
    const qs = new URLSearchParams(tab.params)
    for (const k of ['q', 'language', 'authors', 'sort', 'submitter']) {
      const v = params.get(k)
      if (v) qs.set(k, v)
    }
    return qs.toString()
  }, [params, tab])

  const { data, error, isLoading } = useQuery({
    queryKey: ['mod-queue', query],
    queryFn: () => apiGet<QueueResponse>(`/api/moderation/queue?${query}`),
    refetchInterval: 30_000,
  })

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  const countFor = (key: string): number | undefined => {
    if (!data) return undefined
    if (key === 'all') return data.counts.all
    if (key === 'versions') return data.counts.versions
    if (key === 'unflagged') return undefined
    return data.counts.flags[key as Flag['kind']] ?? 0
  }

  const submitterFilter = params.get('submitter')
  const submitterName = submitterFilter
    ? data?.results.find((r) => r.submitterId === submitterFilter)?.submitterName
    : null

  return (
    <div className="page py-8">
      <PageHeader
        eyebrow="Moderation"
        title="Submissions awaiting a decision"
        subtitle="Oldest first. Flag anything that will take a while, so it gets a second pair of eyes instead of sinking to the back."
        actions={
          data?.results.length ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(`/moderation/${data.results[0]!.id}`)}
            >
              Start reviewing <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null
        }
      />
      <ModNav />

      <div role="tablist" aria-label="Queue views" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const n = countFor(t.key)
          const active = t.key === tab.key
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => set('tab', t.key === 'all' ? null : t.key)}
              className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
            >
              {t.label}
              {n != null ? <span className="tabular-nums opacity-80">{n}</span> : null}
            </button>
          )
        })}
      </div>

      <form
        className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          set('q', text.trim() || null)
        }}
      >
        <div>
          <label htmlFor="q-text" className="sr-only">
            Search titles and author names
          </label>
          <input
            id="q-text"
            className="input"
            placeholder="Search titles and author names"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => set('q', text.trim() || null)}
          />
        </div>
        <div>
          <label htmlFor="q-authors" className="sr-only">
            Authors
          </label>
          <select
            id="q-authors"
            className="input"
            value={params.get('authors') ?? ''}
            onChange={(e) => set('authors', e.target.value || null)}
          >
            <option value="">Any number of authors</option>
            <option value="solo">Solo author</option>
            <option value="multi">Several authors</option>
          </select>
        </div>
        <div>
          <label htmlFor="q-lang" className="sr-only">
            Language
          </label>
          <select
            id="q-lang"
            className="input"
            value={params.get('language') ?? ''}
            onChange={(e) => set('language', e.target.value || null)}
          >
            <option value="">Any language</option>
            <option value="non-en">Not English</option>
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q-sort" className="sr-only">
            Sort
          </label>
          <select
            id="q-sort"
            className="input"
            value={params.get('sort') ?? ''}
            onChange={(e) => set('sort', e.target.value || null)}
          >
            <option value="">Oldest first</option>
            <option value="newest">Newest first</option>
            <option value="authors_asc">Fewest authors first</option>
            <option value="authors_desc">Most authors first</option>
          </select>
        </div>
      </form>

      {submitterFilter ? (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          <span>
            Showing only submissions from <strong>{submitterName ?? 'one submitter'}</strong>.
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => set('submitter', null)}
          >
            Show everyone
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.results.length ? (
        <Empty title="Nothing waiting here">
          {tab.key === 'all'
            ? 'The queue is empty. New submissions appear as soon as authors submit them.'
            : 'No submissions in this view.'}
        </Empty>
      ) : (
        <ul className="space-y-2.5">
          {data.results.map((r) => (
            <Row key={r.id} r={r} />
          ))}
        </ul>
      )}
    </div>
  )
}

export default function ModerationQueue() {
  return (
    <RoleGate need="moderator">
      <QueuePage />
    </RoleGate>
  )
}
