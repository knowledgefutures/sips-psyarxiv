/**
 * The moderation queue. Oldest first by default, with the triage the team asked for: flags for
 * tricky, language and second-opinion cases so hard papers don't silt up, author counts
 * in plain sight, filters by submitter and author count, and a marker when one
 * submitter has several in the queue at once.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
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
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { BulkDecision } from '~/components/moderation/BulkDecision'
import { DecisionNotice, type DecisionResult } from '~/components/moderation/DecisionNotice'
import { FLAG_STYLE } from '~/components/moderation/flags'
import {
  Badge,
  Field,
  FilterBar,
  LayoutToggle,
  ListRow,
  ModFrame,
  ModTable,
  ModTableRow,
  RowList,
  RowMeta,
  Segmented,
  Td,
  useListLayout,
} from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { languageName, LANGUAGES } from '~/components/moderation/languages'
import {
  DEFAULT_TAB,
  listSearch,
  QUEUE_TABS,
  queueQuery,
  queueTab,
  withSearch,
} from '~/components/moderation/queue-list'
import type { Flag, QueueResponse, QueueRow } from '~/components/moderation/types'
import { Empty, ErrorNote, Loading, Notice, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { daysSince } from '~/shared/sql-time'

/** A submission decided on OSF opens in Decisions, where its history is. */
const hrefFor = (r: QueueRow, list: string) =>
  r.source === 'osf' ? `/staff/decisions/${r.id}` : withSearch(`/staff/submissions/${r.id}`, list)

/** When it came in, or for an appeal, when the author appealed. */
const whenFor = (r: QueueRow) =>
  r.appealAt ? `Appealed ${timeAgo(r.appealAt)}` : `Submitted ${timeAgo(r.submittedAt)}`

function accountAge(since: string | null): { text: string; fresh: boolean } {
  if (!since) return { text: 'unknown', fresh: false }
  const days = daysSince(since)
  return { text: timeAgo(since).replace(' ago', ''), fresh: days < 14 }
}

function Row({ r, list }: { r: QueueRow; list: string }) {
  const age = accountAge(r.submitterSince)
  const solo = r.authorCount === 1
  return (
    <ListRow to={hrefFor(r, list)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {r.preprintId ? (
              <Badge tone="brand">
                <Layers className="h-3 w-3" aria-hidden="true" /> Version {r.version ?? '?'}
              </Badge>
            ) : null}
            {r.language !== 'en' ? (
              <Badge tone="info">
                <Languages className="h-3 w-3" aria-hidden="true" /> {languageName(r.language)}
              </Badge>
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
        <RowMeta>
          <div>{whenFor(r)}</div>
          <div className="mt-0.5">
            by {r.submitterName ?? 'unknown'} ·{' '}
            <span className={age.fresh ? 'text-accent-700 font-semibold' : ''}>
              {age.fresh ? 'new account, ' : 'account '}
              {age.text}
            </span>
          </div>
          {r.submitterNotAuthor ? (
            <div className="mt-0.5 font-medium text-amber-800">Submitter not an author</div>
          ) : null}
          {r.otherPending ? (
            <div className="mt-0.5 font-medium text-amber-800">
              +{r.otherPending} more from this submitter
            </div>
          ) : null}
          {r.priorDeclines ? (
            <div className="text-accent-700 mt-0.5 font-medium">Previously declined</div>
          ) : null}
          {r.claimLive && r.claimedByName ? (
            <div className="text-ink-soft mt-0.5 inline-flex items-center gap-1">
              <Lock className="h-3 w-3" aria-hidden="true" /> Open with {r.claimedByName}
            </div>
          ) : null}
        </RowMeta>
      </div>
    </ListRow>
  )
}

/** The queue as a table: one line per submission, for scanning many at once. */
function QueueTable({ rows, stale, list }: { rows: QueueRow[]; stale: boolean; list: string }) {
  return (
    <ModTable
      caption="Submissions awaiting a decision"
      stale={stale}
      head={['Submission', 'Authors', 'Submitter', 'Language', 'Submitted', 'Notes']}
    >
      {rows.map((r) => {
        const age = accountAge(r.submitterSince)
        const solo = r.authorCount === 1
        return (
          <ModTableRow key={r.id} to={hrefFor(r, list)}>
            <Td className="min-w-[18rem]">
              <Link to={hrefFor(r, list)} className="text-ink hover:text-brand-700 font-medium">
                {r.title || '(untitled)'}
              </Link>
              {r.preprintId ? <span className="text-muted"> · v{r.version ?? '?'}</span> : null}
              {r.flags.length ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {r.flags.map((f) => (
                    <span key={f.id} className={`badge ${FLAG_STYLE[f.kind].tone}`}>
                      <FlagIcon className="h-3 w-3" aria-hidden="true" /> {FLAG_STYLE[f.kind].label}
                      {f.value ? ` · ${f.value.toUpperCase()}` : ''}
                    </span>
                  ))}
                </div>
              ) : null}
            </Td>
            <Td>
              <span className={`font-medium ${solo ? 'text-amber-800' : 'text-ink'}`}>
                {solo ? 'Solo' : r.authorCount}
              </span>
              <div className="text-muted line-clamp-1 max-w-[14rem] text-xs">
                {r.authorNames.join(', ')}
              </div>
            </Td>
            <Td className="min-w-[10rem]">
              <span className="text-ink-soft">{r.submitterName ?? 'unknown'}</span>
              <div
                className={`text-xs ${age.fresh ? 'text-accent-700 font-semibold' : 'text-muted'}`}
              >
                {age.fresh ? 'new account, ' : 'account '}
                {age.text}
              </div>
              {r.submitterNotAuthor ? (
                <div className="text-xs font-medium text-amber-800">Not an author</div>
              ) : null}
            </Td>
            <Td nowrap className="text-ink-soft">
              {r.language === 'en' ? 'English' : languageName(r.language)}
            </Td>
            <Td nowrap className="text-ink-soft">
              {r.appealAt ? whenFor(r) : timeAgo(r.submittedAt)}
            </Td>
            <Td className="text-xs">
              {r.otherPending ? (
                <div className="font-medium text-amber-800">+{r.otherPending} from submitter</div>
              ) : null}
              {r.priorDeclines ? (
                <div className="text-accent-700 font-medium">Previously declined</div>
              ) : null}
              {r.claimLive && r.claimedByName ? (
                <div className="text-ink-soft inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" aria-hidden="true" /> {r.claimedByName}
                </div>
              ) : null}
              {!r.otherPending && !r.priorDeclines && !(r.claimLive && r.claimedByName) ? (
                <span className="text-muted">–</span>
              ) : null}
            </Td>
          </ModTableRow>
        )
      })}
    </ModTable>
  )
}

function QueuePage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // The last decision, when it emptied the queue (the review screen sends it here).
  const state = useLocation().state as DecisionResult | null
  const result = state?.notice ? state : null
  const tab = queueTab(params)
  const [text, setText] = useState(params.get('q') ?? '')
  const [layout, setLayout] = useListLayout()

  const query = useMemo(() => queueQuery(params), [params])
  // Carried onto each review, so its next and previous follow this list.
  const list = useMemo(() => listSearch(params, true), [params])

  const { data, error, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['mod-queue', query],
    queryFn: () => apiGet<QueueResponse>(`/api/moderation/queue?${query}`),
    refetchInterval: 30_000,
    // Changing a view or filter keeps the old list on screen (dimmed) until the new one lands.
    placeholderData: keepPreviousData,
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
    if (key === 'flagged') return data.counts.flagged
    if (key === 'with_authors') return data.counts.withAuthors
    if (key === 'appeal_requests') return data.counts.appealRequests
    if (key === 'unflagged') return undefined
    return data.counts.flags[key as Flag['kind']] ?? 0
  }

  const submitterFilter = params.get('submitter')
  const submitterName = submitterFilter
    ? data?.results.find((r) => r.submitterId === submitterFilter)?.submitterName
    : null

  return (
    <ModFrame
      title="Submissions"
      actions={
        <>
          <LayoutToggle value={layout} onChange={setLayout} />
          {data?.results.length ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(hrefFor(data.results[0]!, list))}
            >
              Start reviewing <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </>
      }
    >
      <Segmented
        label="Queue views"
        value={tab.key}
        onChange={(k) => set('tab', k === DEFAULT_TAB ? null : k)}
        options={QUEUE_TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count: countFor(t.key),
        }))}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault()
          set('q', text.trim() || null)
        }}
      >
        <FilterBar>
          <Field id="q-text" label="Search" grow>
            <input
              id="q-text"
              type="search"
              className="input"
              placeholder="Titles and author names"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => set('q', text.trim() || null)}
            />
          </Field>
          <Field id="q-authors" label="Authors">
            <select
              id="q-authors"
              className="input"
              value={params.get('authors') ?? ''}
              onChange={(e) => set('authors', e.target.value || null)}
            >
              <option value="">Any number</option>
              <option value="solo">Solo author</option>
              <option value="multi">Several authors</option>
            </select>
          </Field>
          <Field id="q-lang" label="Language">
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
          </Field>
          <Field id="q-sort" label="Sort">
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
          </Field>
        </FilterBar>
      </form>

      {result ? <DecisionNotice result={result} className="mb-4" /> : null}
      {submitterFilter ? (
        <Notice
          tone="warning"
          className="mb-4"
          action={
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => set('submitter', null)}
            >
              Show everyone
            </button>
          }
        >
          Showing only submissions from <strong>{submitterName ?? 'one submitter'}</strong>.
        </Notice>
      ) : null}
      {submitterFilter && tab.key !== 'with_authors' && data ? (
        <BulkDecision
          key={submitterFilter}
          rows={data.results.filter((r) => r.submitterId === submitterFilter)}
          submitterName={submitterName ?? 'this submitter'}
        />
      ) : null}

      {isLoading ? (
        <Loading label="Loading the queue" rows={4} />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.results.length ? (
        <Empty
          title={
            tab.key === 'all'
              ? 'No submissions waiting'
              : tab.key === 'unflagged'
                ? 'No unflagged submissions waiting'
                : tab.key === 'with_authors'
                  ? 'None with authors'
                  : tab.key === 'appeal_requests'
                    ? 'No appeals waiting'
                    : 'None in this view'
          }
        />
      ) : layout === 'table' ? (
        <QueueTable rows={data.results} stale={isPlaceholderData} list={list} />
      ) : (
        <RowList stale={isPlaceholderData}>
          {data.results.map((r) => (
            <Row key={r.id} r={r} list={list} />
          ))}
        </RowList>
      )}
    </ModFrame>
  )
}

export default function ModerationQueue() {
  // Gate before the page mounts, so its queries never run for someone without the role.
  return (
    <RoleGate need="moderator">
      <QueuePage />
    </RoleGate>
  )
}
