/**
 * The decision history: every accept, reject, revision request and withdrawal — OSF's, imported
 * from 2018 on, and the ones made here — with the moderator, the message sent and the submitter.
 * Filter by outcome, source, year, moderator or text; "Pending on OSF" lists what OSF's moderators haven't
 * decided yet. Each row opens the preprint's moderation page or, for a rejection, the
 * submission read-only. Cards or a table, as the moderators prefer.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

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
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

type Outcome = 'accepted' | 'rejected' | 'declined' | 'revisions' | 'withdrawn' | 'pending'

interface DecisionRow {
  id: string
  outcome: Outcome
  source: 'osf' | 'here'
  title: string | null
  version: number | null
  at: string
  moderatorName: string | null
  /** The submitter took this action themselves (OSF logs a requested withdrawal this way). */
  byAuthor: boolean
  message: string | null
  submitterName: string | null
  submitterSince: string | null
  link: string
}

interface DecisionsResponse {
  results: DecisionRow[]
  total: number
  page: number
  perPage: number
  counts: Record<'accepted' | 'rejected' | 'revisions' | 'withdrawn' | 'pending', number>
  /** Moderators and admins here; OSF decisions count once an OSF account is linked. */
  moderators: { id: string; name: string; osfLinked: boolean }[]
}

const OUTCOME: Record<
  Outcome,
  { label: string; tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral' }
> = {
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  declined: { label: 'Declined', tone: 'danger' },
  revisions: { label: 'Revisions requested', tone: 'info' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
  pending: { label: 'Pending on OSF', tone: 'warning' },
}

const YEARS = Array.from({ length: 2026 - 2018 + 1 }, (_, i) => 2026 - i)

function OutcomeBadge({ o }: { o: Outcome }) {
  return <Badge tone={OUTCOME[o].tone}>{OUTCOME[o].label}</Badge>
}

function SourceBadge({ s }: { s: 'osf' | 'here' }) {
  return s === 'osf' ? <Badge tone="neutral">On OSF</Badge> : <Badge tone="brand">Here</Badge>
}

function who(r: DecisionRow): string {
  if (r.byAuthor) return r.outcome === 'withdrawn' ? "At the author's request" : 'The author'
  return r.moderatorName ?? (r.source === 'osf' ? 'An OSF moderator' : 'A moderator')
}

function DecisionCard({ r }: { r: DecisionRow }) {
  const osf = r.source === 'osf'
  return (
    <ListRow to={r.link} osf={osf}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <OutcomeBadge o={r.outcome} />
            <SourceBadge s={r.source} />
            {r.version && r.version > 1 ? <Badge tone="brand">Version {r.version}</Badge> : null}
          </div>
          <div className="text-ink mt-1 font-serif text-lg leading-snug">
            {r.title || '(untitled)'}
          </div>
          {r.submitterName ? (
            <div className="text-ink-soft mt-0.5 text-sm">
              Submitted by <span className="text-ink">{r.submitterName}</span>
              {r.submitterSince ? (
                <span className="text-muted">
                  {' '}
                  · OSF account {timeAgo(r.submitterSince).replace(' ago', '')}
                </span>
              ) : null}
            </div>
          ) : null}
          {r.message ? (
            <p className="text-ink-soft mt-1.5 line-clamp-2 text-sm">“{r.message}”</p>
          ) : null}
        </div>
        <RowMeta>
          <div>
            {r.outcome === 'pending' ? 'Submitted' : 'Decided'} {formatDate(r.at)}
          </div>
          {r.outcome !== 'pending' ? (
            <div className="mt-0.5">{r.byAuthor ? who(r) : `by ${who(r)}`}</div>
          ) : null}
        </RowMeta>
      </div>
    </ListRow>
  )
}

function DecisionTable({ rows, stale }: { rows: DecisionRow[]; stale: boolean }) {
  return (
    <ModTable
      caption="Decisions"
      stale={stale}
      head={['Outcome', 'Preprint', 'Submitter', 'Moderator', 'Date', 'Message']}
    >
      {rows.map((r) => (
        <ModTableRow key={r.id} to={r.link}>
          <Td nowrap>
            <div className="flex flex-col items-start gap-1">
              <OutcomeBadge o={r.outcome} />
              <SourceBadge s={r.source} />
            </div>
          </Td>
          <Td className="min-w-[18rem]">
            <Link to={r.link} className="text-ink hover:text-brand-700 font-medium">
              {r.title || '(untitled)'}
            </Link>
            {r.version && r.version > 1 ? (
              <span className="text-muted"> · v{r.version}</span>
            ) : null}
          </Td>
          <Td className="text-ink-soft">
            {r.submitterName ?? '–'}
            {r.submitterSince ? (
              <div className="text-muted text-xs">since {r.submitterSince.slice(0, 4)}</div>
            ) : null}
          </Td>
          <Td className="text-ink-soft">{r.outcome === 'pending' ? '–' : who(r)}</Td>
          <Td nowrap className="text-ink-soft tabular-nums">
            {formatDate(r.at)}
          </Td>
          <Td className="text-ink-soft max-w-[22rem]">
            {r.message ? (
              <span className="line-clamp-2">{r.message}</span>
            ) : (
              <span className="text-muted">–</span>
            )}
          </Td>
        </ModTableRow>
      ))}
    </ModTable>
  )
}

function DecisionList() {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const [layout, setLayout] = useListLayout()
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k !== 'page') next.delete('page')
    setParams(next)
  }
  const qs = params.toString()
  const { data, error, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['mod-decisions', qs],
    queryFn: () => apiGet<DecisionsResponse>(`/api/moderation/decisions?${qs}`),
    placeholderData: keepPreviousData,
  })
  const outcome = params.get('outcome') ?? ''
  const moderatorId = params.get('moderator') ?? ''
  const moderator = data?.moderators.find((m) => m.id === moderatorId)
  const c = data?.counts
  const all = c ? c.accepted + c.rejected + c.revisions + c.withdrawn : undefined

  return (
    <ModFrame
      title="Decision history"
      subtitle="Moderation decisions made on OSF since 2018 and on this site, with the message sent to the authors. Rejected submissions open read-only. Accepted and withdrawn preprints open with their full history."
      actions={<LayoutToggle value={layout} onChange={setLayout} />}
    >
      <Segmented
        label="Outcome"
        value={outcome || 'all'}
        onChange={(k) => set('outcome', k === 'all' ? null : k)}
        options={[
          { key: 'all', label: 'All decisions', count: all },
          { key: 'accepted', label: 'Accepted', count: c?.accepted },
          { key: 'rejected', label: 'Rejected', count: c?.rejected },
          { key: 'revisions', label: 'Revisions requested', count: c?.revisions },
          { key: 'withdrawn', label: 'Withdrawn', count: c?.withdrawn },
          { key: 'pending', label: 'Pending on OSF', count: c?.pending },
        ]}
      />

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          set('q', text.trim() || null)
        }}
      >
        <FilterBar>
          <Field id="hq" label="Search" grow>
            <div className="flex gap-2">
              <input
                id="hq"
                type="search"
                className="input"
                placeholder="Titles and submitters"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button className="btn btn-secondary shrink-0">
                <Search className="h-4 w-4" aria-hidden="true" /> Search
              </button>
            </div>
          </Field>
          <Field id="hsource" label="Made">
            <select
              id="hsource"
              className="input"
              value={params.get('source') ?? ''}
              onChange={(e) => set('source', e.target.value || null)}
              disabled={outcome === 'pending'}
            >
              <option value="">On OSF and here</option>
              <option value="osf">On OSF</option>
              <option value="here">Here</option>
            </select>
          </Field>
          <Field id="hyear" label="Year">
            <select
              id="hyear"
              className="input"
              value={params.get('year') ?? ''}
              onChange={(e) => set('year', e.target.value || null)}
              disabled={outcome === 'pending'}
            >
              <option value="">Any year</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </Field>
          <Field id="hmoderator" label="Moderator">
            <select
              id="hmoderator"
              className="input"
              value={moderatorId}
              onChange={(e) => set('moderator', e.target.value || null)}
              disabled={outcome === 'pending'}
            >
              <option value="">Anyone</option>
              {/* Keep a linked moderator selectable while the list loads. */}
              {moderatorId && !data ? <option value={moderatorId}>…</option> : null}
              {data?.moderators.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        </FilterBar>
      </form>

      {moderator && outcome !== 'pending' ? (
        <p className="text-muted mb-3 text-xs">
          {moderator.osfLinked
            ? `Decisions ${moderator.name} made here and on OSF.`
            : `Decisions ${moderator.name} made here. Their OSF decisions are included once they link their OSF account under Account.`}
        </p>
      ) : null}

      {outcome === 'rejected' ? (
        <p className="text-muted mb-3 text-xs">
          OSF retains few rejected submissions from before 2025, so most rejections listed here date
          from 2025–26.
        </p>
      ) : null}

      {error ? <ErrorNote error={error} /> : null}
      {isLoading ? <Loading label="Loading the history" rows={6} /> : null}
      {data && !data.results.length ? (
        <Empty title="No matching decisions">
          Try fewer search terms, another outcome, another year, or another moderator.
        </Empty>
      ) : null}
      {data?.results.length ? (
        <>
          {layout === 'table' ? (
            <DecisionTable rows={data.results} stale={isPlaceholderData} />
          ) : (
            <RowList stale={isPlaceholderData}>
              {data.results.map((r) => (
                <DecisionCard key={r.id} r={r} />
              ))}
            </RowList>
          )}
          <Pager
            page={data.page}
            perPage={data.perPage}
            total={data.total}
            onPage={(p) => set('page', String(p))}
          />
        </>
      ) : null}
    </ModFrame>
  )
}

export default function DecisionHistory() {
  return (
    <RoleGate need="moderator">
      <DecisionList />
    </RoleGate>
  )
}
