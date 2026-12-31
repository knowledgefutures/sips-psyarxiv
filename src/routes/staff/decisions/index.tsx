/**
 * The decision history: every accept, reject, revision request and withdrawal — OSF's, imported
 * from 2018 on, and the ones made here — with the moderator, the message sent and the submitter.
 * Filter by outcome, source, year, moderator, flag or text; "Pending on OSF" lists what OSF's moderators haven't
 * decided yet. Each row opens the preprint's moderation page or, for a rejection, the
 * submission read-only. Cards or a table, as the moderators prefer.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Flag as FlagIcon, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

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
import { Pager } from '~/components/moderation/Pager'
import type { Flag } from '~/components/moderation/types'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

type Outcome =
  | 'accepted'
  | 'rejected'
  | 'declined'
  | 'revisions'
  | 'withdrawn'
  | 'canceled'
  | 'pending'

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
  /** Replaced by a later decision (shared/decision-change.ts): who changed it, when, and why. */
  replaced?: { at: string; by: string | null; note: string | null } | null
  /** This decision replaced an earlier one. */
  changed?: boolean
  /** The submission's flags, kept after the decision; resolved ones are left out. */
  flags?: Flag[]
  /** The author's appeal of the decision (shared/appeals.ts). */
  appeal?: 'requested' | 'denied' | 'granted' | null
}

interface DecisionsResponse {
  results: DecisionRow[]
  total: number
  page: number
  perPage: number
  counts: Record<
    'accepted' | 'rejected' | 'declined' | 'revisions' | 'withdrawn' | 'canceled' | 'pending',
    number
  >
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
  // Pulled by the author before a decision: listed, never counted as a decision.
  canceled: { label: 'Canceled', tone: 'neutral' },
  pending: { label: 'Pending on OSF', tone: 'warning' },
}

const THIS_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: THIS_YEAR - 2018 + 1 }, (_, i) => THIS_YEAR - i)

const APPEAL_LABEL = {
  requested: 'Appeal requested',
  denied: 'Appeal denied',
  granted: 'Appeal granted',
} as const

function OutcomeBadge({ o, replaced }: { o: Outcome; replaced?: boolean }) {
  return replaced ? (
    <Badge tone="neutral">
      <s>{OUTCOME[o].label}</s>
    </Badge>
  ) : (
    <Badge tone={OUTCOME[o].tone}>{OUTCOME[o].label}</Badge>
  )
}

/** A changed decision: the replaced one struck through, with who changed it, when, and why. */
function ChangeNote({ r }: { r: DecisionRow }) {
  if (r.replaced) {
    return (
      <div className="text-ink-soft mt-1 text-xs">
        Replaced by {r.replaced.by ?? 'a moderator'}, {formatDate(r.replaced.at)}
        {r.replaced.note ? <span className="text-muted">: {r.replaced.note}</span> : null}
      </div>
    )
  }
  if (r.changed) return <div className="text-muted mt-1 text-xs">Replaced an earlier decision</div>
  return null
}

/**
 * The submission's flags, and an appeal that was only asked for or turned down (no flag), as one
 * quiet line of text: on this page a colored badge is the outcome.
 */
function Flags({ r, className = '' }: { r: DecisionRow; className?: string }) {
  const labels = (r.flags ?? []).map(
    (f) => FLAG_STYLE[f.kind].label + (f.value ? ` (${f.value.toUpperCase()})` : ''),
  )
  if (r.appeal) labels.push(APPEAL_LABEL[r.appeal])
  if (!labels.length) return null
  return (
    <div className={`text-ink-soft flex items-start gap-1.5 ${className}`}>
      <FlagIcon className="text-muted mt-[0.2em] h-[1em] w-[1em] shrink-0" aria-hidden="true" />
      <span>
        <span className="sr-only">Flags: </span>
        {labels.join(', ')}
      </span>
    </div>
  )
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
            <OutcomeBadge o={r.outcome} replaced={!!r.replaced} />
            <SourceBadge s={r.source} />
            {r.version && r.version > 1 ? <Badge tone="brand">Version {r.version}</Badge> : null}
          </div>
          <div
            className={`mt-1 font-serif text-lg leading-snug ${r.replaced ? 'text-muted line-through' : 'text-ink'}`}
          >
            {r.title || '(untitled)'}
          </div>
          <Flags r={r} className="mt-1 text-sm" />
          <ChangeNote r={r} />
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
              <OutcomeBadge o={r.outcome} replaced={!!r.replaced} />
              <SourceBadge s={r.source} />
            </div>
          </Td>
          <Td className="min-w-[18rem]">
            <Link
              to={r.link}
              className={`hover:text-brand-700 font-medium ${r.replaced ? 'text-muted line-through' : 'text-ink'}`}
            >
              {r.title || '(untitled)'}
            </Link>
            {r.version && r.version > 1 ? (
              <span className="text-muted"> · v{r.version}</span>
            ) : null}
            <Flags r={r} className="mt-1 text-xs" />
            <ChangeNote r={r} />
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

/**
 * The search on a line of its own above the four menus, or all five on one line where they fit.
 * The Moderator menu has a set width: left to itself it is as wide as the longest name.
 */
const FILTERS_WIDE =
  'sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:[&>:first-child]:col-span-full xl:grid-cols-[minmax(0,1fr)_auto_auto_11rem_auto] xl:[&>:first-child]:col-span-1'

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
  const c = data?.counts
  const all = c ? c.accepted + c.rejected + c.declined + c.revisions + c.withdrawn : undefined

  return (
    <ModFrame title="Decisions" actions={<LayoutToggle value={layout} onChange={setLayout} />}>
      <Segmented
        label="Outcome"
        value={outcome || 'all'}
        onChange={(k) => set('outcome', k === 'all' ? null : k)}
        options={[
          { key: 'all', label: 'All decisions', count: all },
          { key: 'accepted', label: 'Accepted', count: c?.accepted },
          { key: 'rejected', label: 'Rejected', count: c?.rejected },
          { key: 'declined', label: 'Declined', count: c?.declined },
          { key: 'revisions', label: 'Revisions requested', count: c?.revisions },
          { key: 'withdrawn', label: 'Withdrawn', count: c?.withdrawn },
          { key: 'canceled', label: 'Canceled', count: c?.canceled },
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
        <FilterBar wide={FILTERS_WIDE}>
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
          <Field id="hflag" label="Flag">
            <select
              id="hflag"
              className="input"
              value={params.get('flag') ?? ''}
              onChange={(e) => set('flag', e.target.value || null)}
            >
              <option value="">Any or none</option>
              <option value="any">Any flag</option>
              {(Object.keys(FLAG_STYLE) as Flag['kind'][]).map((k) => (
                <option key={k} value={k}>
                  {FLAG_STYLE[k].label}
                </option>
              ))}
            </select>
          </Field>
        </FilterBar>
      </form>

      {error ? <ErrorNote error={error} /> : null}
      {isLoading ? <Loading label="Loading the history" rows={6} /> : null}
      {data && !data.results.length ? <Empty title="No matching decisions" /> : null}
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
