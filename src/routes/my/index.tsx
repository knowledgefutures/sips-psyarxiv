/**
 * My preprints: every submission and posted preprint, in tabs by stage (All, Drafts, In
 * progress, Posted, Not accepted) under one search and sort. All is a compact table whose rows
 * open in place; the stage tabs list full rows. A posted preprint's edit controls and the
 * submissions that made it open under Manage. Every row shows the user's access to it.
 */
import {
  ChevronDown,
  FilePlus2,
  GitBranchPlus,
  PencilLine,
  Search as SearchIcon,
  Undo2,
} from 'lucide-react'
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'

import { CancelVersion } from '~/components/CancelVersion'
import { PreprintKeywords } from '~/components/PreprintKeywords'
import { SignInRequired } from '~/components/public/states'
import { PublicationDoi } from '~/components/PublicationDoi'
import { errorMessage, useMine, useSubmissionWrite } from '~/components/submit/api'
import { AppealBox, SubmitAgain } from '~/components/submit/Appeal'
import { PreprintPeople } from '~/components/submit/PreprintPeople'
import {
  Empty,
  ErrorNote,
  formatDate,
  Loading,
  Page,
  PageHeader,
  StateBadge,
} from '~/components/ui'
import { doiUrl } from '~/lib/catalog'
import { connectUrl, useAppContext } from '~/lib/context'
import type {
  MyPreprintRow,
  MySubmissionRow,
  OsfClaimNotice,
  PublicDecision,
} from '~/shared/submission'
import { canTake, TAKEN_BACK, wasTakenBack } from '~/shared/workflow'

import {
  acceptedByPreprint,
  isTab,
  itemTitle,
  matches,
  sortItems,
  TABS,
  toItems,
  type Item,
  type Sort,
  type Tab,
} from './_items'

const ACCESS: Record<string, string> = {
  submitter: 'Submitter, full access',
  admin: 'Admin, full access',
  write: 'Co-author, can edit',
  edit: 'Co-author, can edit',
  read: 'Co-author, can view',
  view: 'Co-author, can view',
}

const HINTS: Partial<Record<Tab, string>> = {
  drafts: 'Only you and co-authors who can edit see these.',
  posted:
    'Update a preprint or request a withdrawal under Manage. Both are moderated like submissions; keywords and the journal article DOI change without moderation.',
  past: 'Submissions that did not become preprints, here and on OSF. Accepted ones are under Posted.',
}

const EMPTY: Record<Tab, string> = {
  all: 'Nothing here yet.',
  drafts: 'No drafts.',
  progress: 'Nothing is with the moderators.',
  posted: 'No posted preprints yet.',
  past: 'Nothing here.',
}

const INVALIDATE = ['my-submissions'] as const

/** The user's access to a submission or preprint, last in the row's badges on every row. */
function AccessBadge({ access }: { access: string | undefined | null }) {
  const label = access ? ACCESS[access] : undefined
  if (!label) return null
  return (
    <span className="badge border-line bg-surface text-ink-soft">
      <span className="sr-only">Your access: </span>
      {label}
    </span>
  )
}

const OsfBadge = () => <span className="badge border-line text-muted">From OSF</span>

/**
 * A moderator's message, folded to two lines when long. Whole once opened: OSF rows have no
 * History page to read the rest on. No name: PsyArXiv's comments were anonymous on OSF too.
 */
function Message({ m, osf }: { m: PublicDecision; osf: boolean }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!m.message) return null
  const long = m.message.length > 180 || m.message.includes('\n')
  return (
    <div className="border-line mt-2 max-w-3xl border-l-2 pl-3 text-sm">
      <p className="text-muted text-xs">
        Moderator’s message{osf ? ' on OSF' : ''}, {formatDate(m.at)}
      </p>
      <p
        id={id}
        className={`text-ink-soft whitespace-pre-line ${long && !open ? 'line-clamp-2' : ''}`}
      >
        {m.message}
      </p>
      {long ? (
        <button
          type="button"
          className="btn-link text-xs"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Show less' : 'Show the full message'}
        </button>
      ) : null}
    </div>
  )
}

/**
 * "Cancel submission", confirmed inline: a submission taken out of moderation before a decision
 * is canceled, never a withdrawal.
 */
function CancelButton({ id }: { id: string }) {
  const [confirm, setConfirm] = useState(false)
  const write = useSubmissionWrite(id)
  if (!confirm)
    return (
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirm(true)}>
        Cancel submission
      </button>
    )
  return (
    <div className="border-line w-full rounded border p-3 text-sm">
      <p className="text-ink font-medium">Cancel this submission?</p>
      <p className="text-ink-soft mt-1">
        It leaves moderation and cannot be reopened. It was never public, so it is not a withdrawal.
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={write.transition.isPending}
          onClick={() => write.transition.mutate('cancel', { onSuccess: () => setConfirm(false) })}
        >
          Cancel submission
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
          Keep it
        </button>
      </div>
      {write.transition.error ? (
        <p role="alert" className="text-accent-700 mt-2">
          {errorMessage(write.transition.error)}
        </p>
      ) : null}
    </div>
  )
}

const editable = (s: MySubmissionRow) =>
  s.source !== 'osf' &&
  s.role !== 'view' &&
  (s.state === 'draft' || s.state === 'revisions_requested')

/** A submission's title: to the editor when it can be edited, its history otherwise. */
function SubmissionTitle({ s }: { s: MySubmissionRow }) {
  const title = s.title || 'Untitled submission'
  // OSF history has nothing to open: shown for the record.
  if (s.source === 'osf') return <span className="text-ink font-serif text-lg">{title}</span>
  return (
    <Link
      to={editable(s) ? `/submit/${s.id}` : `/my/${s.id}`}
      className="link text-ink font-serif text-lg no-underline hover:underline"
    >
      {title}
    </Link>
  )
}

function SubmissionBadges({ s, state = true }: { s: MySubmissionRow; state?: boolean }) {
  return (
    <>
      {state ? <StateBadge state={s.state} /> : null}
      {s.version && s.version > 1 ? (
        <span className="badge border-line text-muted">Version {s.version}</span>
      ) : null}
      {s.source === 'osf' ? <OsfBadge /> : null}
      <AccessBadge access={s.role} />
    </>
  )
}

/** A submission's dates, message and actions: under its title, or opened in the All table. */
function SubmissionBody({ s }: { s: MySubmissionRow }) {
  const osf = s.source === 'osf'
  return (
    <>
      <div className="text-muted mt-1 text-xs">
        {wasTakenBack(s)
          ? `Started ${formatDate(s.createdAt)} · ${TAKEN_BACK.label}, not submitted again yet`
          : s.submittedAt
            ? `Submitted ${formatDate(s.submittedAt)}`
            : `Started ${formatDate(s.createdAt)}`}
        {s.decidedAt ? ` · Decided ${formatDate(s.decidedAt)}` : ''}
      </div>
      {s.lastMessage ? <Message m={s.lastMessage} osf={osf} /> : null}
      {osf ? (
        s.state === 'rejected' ? (
          <>
            <div className="mt-2 flex flex-wrap gap-2">
              <SubmitAgain id={s.id} small />
            </div>
            <AppealBox id={s.id} className="mt-2" />
          </>
        ) : null
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {editable(s) ? (
            <Link to={`/submit/${s.id}`} className="btn btn-primary btn-sm">
              {s.state === 'revisions_requested' ? 'Revise and resubmit' : 'Continue editing'}
            </Link>
          ) : null}
          <Link to={`/my/${s.id}`} className="btn btn-secondary btn-sm">
            History
          </Link>
          {s.state === 'accepted' && s.preprintId ? (
            <Link to={`/preprint/${s.preprintId}`} className="btn btn-secondary btn-sm">
              View preprint
            </Link>
          ) : null}
          {canTake('cancel', s.state) ? <CancelButton id={s.id} /> : null}
        </div>
      )}
    </>
  )
}

function SubmissionRow({ s }: { s: MySubmissionRow }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <SubmissionTitle s={s} />
        <SubmissionBadges s={s} />
      </div>
      <SubmissionBody s={s} />
    </li>
  )
}

function PreprintStatus({ p }: { p: MyPreprintRow }) {
  return (
    <>
      {p.state === 'withdrawn' ? (
        <span className="badge border-accent-400 bg-accent-50 text-accent-700">Withdrawn</span>
      ) : (
        <span className="badge border-emerald-300 bg-emerald-50 text-emerald-900">Posted</span>
      )}
      {p.withdrawal?.state === 'pending' ? (
        <span className="badge border-amber-300 bg-amber-50 text-amber-900">
          Withdrawal requested
        </span>
      ) : null}
    </>
  )
}

function PreprintBadges({ p, status = true }: { p: MyPreprintRow; status?: boolean }) {
  return (
    <>
      {status ? <PreprintStatus p={p} /> : null}
      {p.currentVersion > 1 ? (
        <span className="badge border-line text-muted">Version {p.currentVersion}</span>
      ) : null}
      {p.source === 'osf' ? <OsfBadge /> : null}
      <AccessBadge access={p.role} />
    </>
  )
}

/** The submissions that made a preprint: their history pages, or OSF's messages on them. */
function AcceptedList({ subs }: { subs: MySubmissionRow[] }) {
  return (
    <div>
      <h3 className="text-ink text-sm font-semibold">Submissions</h3>
      <ul className="mt-1 space-y-2 text-sm">
        {subs.map((s) => (
          <li key={s.id}>
            <span className="text-ink-soft">
              Version {s.version ?? 1}, accepted {formatDate(s.decidedAt)}
              {s.source === 'osf' ? ' on OSF' : ''}
            </span>
            {s.source !== 'osf' ? (
              <>
                {' · '}
                <Link to={`/my/${s.id}`} className="link">
                  History
                </Link>
              </>
            ) : null}
            {s.lastMessage ? <Message m={s.lastMessage} osf={s.source === 'osf'} /> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A posted preprint's edit controls, access, and the submissions that made it. */
function PreprintManage({ p, accepted }: { p: MyPreprintRow; accepted: MySubmissionRow[] }) {
  const canEdit = p.state === 'published' && p.role !== 'read'
  const pendingWithdrawal = p.withdrawal?.state === 'pending'
  return (
    <div className="border-line bg-paper mt-3 space-y-3 rounded border p-3">
      {canEdit ? (
        <>
          <div className="flex flex-wrap gap-2">
            {p.openSubmissionId && p.openSubmissionMine === false ? (
              <>
                <span className="text-ink-soft self-center text-sm">
                  {p.openSubmissionBy ?? 'Another author'} has an update in progress.
                </span>
                {p.role === 'submitter' || p.role === 'admin' ? (
                  <CancelVersion submissionId={p.openSubmissionId} invalidate={INVALIDATE} />
                ) : null}
              </>
            ) : p.openSubmissionId ? (
              <Link to={`/submit/${p.openSubmissionId}`} className="btn btn-secondary btn-sm">
                <GitBranchPlus className="h-3.5 w-3.5" aria-hidden="true" /> Update in progress
              </Link>
            ) : (
              <Link
                to={`/submit/new?version=${p.id}`}
                className="btn btn-secondary btn-sm"
                title="Change the manuscript, title, authors, license, links, or other details. A moderator reviews the update, and it becomes a new version."
              >
                <PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Update preprint
              </Link>
            )}
            {!pendingWithdrawal ? (
              <Link to={`/my/withdraw/${p.id}`} className="btn btn-secondary btn-sm">
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Request withdrawal
              </Link>
            ) : null}
          </div>
          <PreprintKeywords preprintId={p.id} keywords={p.tags} invalidate={INVALIDATE} />
          <PublicationDoi
            preprintId={p.id}
            publicationDoi={p.publicationDoi}
            invalidate={INVALIDATE}
          />
        </>
      ) : null}
      {p.managesAccess ? <PreprintPeople preprintId={p.id} /> : null}
      {accepted.length ? <AcceptedList subs={accepted} /> : null}
    </div>
  )
}

const hasManage = (p: MyPreprintRow, accepted: MySubmissionRow[]) =>
  (p.state === 'published' && p.role !== 'read') || p.managesAccess || accepted.length > 0

/** A preprint's dates, DOI and withdrawal; its Manage panel when `open`. */
function PreprintBody({
  p,
  accepted,
  open,
  toggle,
}: {
  p: MyPreprintRow
  accepted: MySubmissionRow[]
  open: boolean
  /** The Manage button, between the preprint's dates and its panel. */
  toggle?: ReactNode
}) {
  return (
    <>
      <div className="text-muted mt-1 text-xs">
        First posted {formatDate(p.firstPostedAt)}
        {p.currentVersion > 1
          ? ` · Version ${p.currentVersion} posted ${formatDate(p.versionPostedAt)}`
          : ''}
        {p.doi ? (
          <>
            {' · DOI '}
            <a href={doiUrl(p.doi)} target="_blank" rel="noreferrer" className="link break-all">
              {doiUrl(p.doi)}
            </a>
          </>
        ) : null}
      </div>
      {p.withdrawal?.state === 'pending' ? (
        <p className="text-ink-soft mt-2 text-sm">
          Withdrawal requested {formatDate(p.withdrawal.createdAt)}, awaiting a moderator.
          {p.withdrawal.mine !== false ? (
            <>
              {' '}
              <Link to={`/my/withdraw/${p.id}?request=${p.withdrawal.id}`} className="link">
                View request
              </Link>
            </>
          ) : (
            ' A co-author asked.'
          )}
        </p>
      ) : null}
      {toggle}
      {open ? <PreprintManage p={p} accepted={accepted} /> : null}
    </>
  )
}

function PreprintRow({ p, accepted }: { p: MyPreprintRow; accepted: MySubmissionRow[] }) {
  const [open, setOpen] = useState(false)
  const manage = hasManage(p, accepted)
  const editing = p.state === 'published' && p.role !== 'read'
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={`/preprint/${p.id}`}
          className="link text-ink font-serif text-lg no-underline hover:underline"
        >
          {p.title}
        </Link>
        <PreprintBadges p={p} />
      </div>
      <PreprintBody
        p={p}
        accepted={accepted}
        open={open}
        toggle={
          manage ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-2"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? 'Close' : editing ? 'Manage' : 'Details'}
              <span className="sr-only">: {p.title}</span>
            </button>
          ) : null
        }
      />
    </li>
  )
}

/** One row of the All table, with its details opening in a row below. */
function AllRow({ item, accepted }: { item: Item; accepted: MySubmissionRow[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const title = itemTitle(item)
  const date = item.at ? formatDate(new Date(item.at).toISOString()) : '–'
  return (
    <>
      <tr className="border-line grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t py-2 sm:table-row sm:py-0">
        <td className="sm:py-3 sm:pr-3 sm:pl-1">
          {item.kind === 'submission' ? (
            <SubmissionTitle s={item.s} />
          ) : (
            <Link
              to={`/preprint/${item.p.id}`}
              className="link text-ink font-serif text-lg no-underline hover:underline"
            >
              {title}
            </Link>
          )}
          <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            {item.kind === 'submission' ? (
              <SubmissionBadges s={item.s} state={false} />
            ) : (
              <PreprintBadges p={item.p} status={false} />
            )}
          </div>
        </td>
        <td className="col-start-1 pt-1 sm:py-3 sm:pr-3">
          <div className="flex flex-wrap gap-1.5">
            {item.kind === 'submission' ? (
              <StateBadge state={item.s.state} />
            ) : (
              <PreprintStatus p={item.p} />
            )}
          </div>
        </td>
        <td className="text-muted col-start-1 pt-1 text-xs whitespace-nowrap sm:py-3 sm:pr-3 sm:text-sm">
          <span className="sm:hidden">Last activity </span>
          {date}
        </td>
        <td className="col-start-2 row-span-3 row-start-1 sm:py-3 sm:pr-1 sm:text-right">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            {open ? 'Close' : 'Open'}
            <span className="sr-only">: {title}</span>
          </button>
        </td>
      </tr>
      {open ? (
        <tr id={id} className="block sm:table-row">
          <td colSpan={4} className="block pb-4 sm:table-cell sm:px-1">
            {item.kind === 'submission' ? (
              <SubmissionBody s={item.s} />
            ) : (
              <PreprintBody p={item.p} accepted={accepted} open={hasManage(item.p, accepted)} />
            )}
          </td>
        </tr>
      ) : null}
    </>
  )
}

function AllTable({
  items,
  accepted,
}: {
  items: Item[]
  accepted: Map<string, MySubmissionRow[]>
}) {
  return (
    <table className="w-full text-left text-sm sm:table-fixed">
      <thead className="sr-only sm:not-sr-only sm:table-header-group">
        <tr className="text-muted text-xs">
          <th scope="col" className="pb-2 pl-1 font-semibold">
            Title
          </th>
          <th scope="col" className="w-44 pb-2 font-semibold">
            Status
          </th>
          <th scope="col" className="w-32 pb-2 font-semibold">
            Last activity
          </th>
          <th scope="col" className="w-24 pb-2 font-semibold">
            <span className="sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody className="block sm:table-row-group">
        {items.map((i) => (
          <AllRow
            key={i.key}
            item={i}
            accepted={i.kind === 'preprint' ? (accepted.get(i.p.id) ?? []) : []}
          />
        ))}
      </tbody>
    </table>
  )
}

function Rows({ items, accepted }: { items: Item[]; accepted: Map<string, MySubmissionRow[]> }) {
  return (
    <ul className="divide-line divide-y">
      {items.map((i) =>
        i.kind === 'submission' ? (
          <SubmissionRow key={i.key} s={i.s} />
        ) : (
          <PreprintRow key={i.key} p={i.p} accepted={accepted.get(i.p.id) ?? []} />
        ),
      )}
    </ul>
  )
}

/** In progress: revision requests first, then what is with the moderators. */
function InProgress({
  items,
  accepted,
}: {
  items: Item[]
  accepted: Map<string, MySubmissionRow[]>
}) {
  const revise = items.filter((i) => i.kind === 'submission' && i.s.state === 'revisions_requested')
  const waiting = items.filter((i) => !revise.includes(i))
  return (
    <div className="space-y-6">
      {revise.length ? (
        <section>
          <h2 className="text-lg">Revisions requested</h2>
          <p className="text-muted text-sm">A moderator asked for changes.</p>
          <Rows items={revise} accepted={accepted} />
        </section>
      ) : null}
      {waiting.length ? (
        <section>
          <h2 className="text-lg">Awaiting moderation</h2>
          <p className="text-muted text-sm">Usually decided within 24–72 hours.</p>
          <Rows items={waiting} accepted={accepted} />
        </section>
      ) : null}
    </div>
  )
}

/** Tabs by stage, each with its count under the current search; arrow keys move between them. */
function Tabs({
  tab,
  onChange,
  counts,
  attention,
  panelId,
}: {
  tab: Tab
  onChange: (t: Tab) => void
  counts: Record<Tab, number>
  attention: number
  panelId: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (e: KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.key === tab)
    const to =
      e.key === 'ArrowRight'
        ? (at + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (at + TABS.length - 1) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    onChange(TABS[to]!.key)
    refs.current[to]?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label="Stage"
      className="border-line flex gap-1 overflow-x-auto border-b"
    >
      {TABS.map((t, n) => {
        const on = t.key === tab
        const hot = t.key === 'progress' && attention > 0
        return (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[n] = el
            }}
            id={`my-tab-${t.key}`}
            role="tab"
            type="button"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.key)}
            onKeyDown={onKeyDown}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap ${
              on
                ? 'border-brand-600 text-ink font-semibold'
                : 'text-ink-soft hover:text-ink border-transparent'
            }`}
          >
            {t.label}
            <span
              className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${
                hot ? 'bg-amber-100 text-amber-900' : 'bg-line text-ink-soft'
              }`}
            >
              {counts[t.key].toLocaleString('en')}
            </span>
            {hot ? (
              <span className="sr-only">
                , {attention} {attention === 1 ? 'needs' : 'need'} your attention
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

/**
 * "We linked your OSF account": after the last claim that found any preprints, until this browser
 * dismisses it. No count: the one counted at the claim went stale as later imports (OSF
 * permissions) added more, and Posted shows them all.
 */
function OsfClaimBanner({ claim, onShow }: { claim: OsfClaimNotice; onShow: () => void }) {
  const key = `psyarxiv:osf-claim-seen:${claim.id}`
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  if (hidden) return null
  return (
    <div className="card mb-6 flex items-start gap-3 p-4" role="status">
      <p className="text-ink m-0 flex-1 text-sm">
        We linked your OSF account. Your preprints from OSF are under{' '}
        <button type="button" className="btn-link" onClick={onShow}>
          Posted
        </button>
        . Where you could edit one on OSF, you can add new versions or request a withdrawal here.
      </p>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          try {
            localStorage.setItem(key, '1')
          } catch {
            // Private mode: it shows again next time, which is harmless.
          }
          setHidden(true)
        }}
      >
        Dismiss
      </button>
    </div>
  )
}

function Toolbar({
  q,
  setQ,
  sort,
  setSort,
}: {
  q: string
  setQ: (q: string) => void
  sort: Sort
  setSort: (s: Sort) => void
}) {
  return (
    <div className="my-4 flex flex-wrap items-center gap-3">
      <div className="relative min-w-48 flex-1">
        <SearchIcon
          className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <label htmlFor="my-search" className="sr-only">
          Search titles
        </label>
        <input
          id="my-search"
          type="search"
          className="input pl-9"
          placeholder="Search titles"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="my-sort" className="text-ink-soft text-sm">
          Sort
        </label>
        <select
          id="my-sort"
          className="input w-auto"
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
        >
          <option value="recent">Last activity</option>
          <option value="title">Title</option>
        </select>
      </div>
    </div>
  )
}

function Panel({ tab, children }: { tab: Tab; children: ReactNode }) {
  return (
    <div role="tabpanel" id="my-panel" aria-labelledby={`my-tab-${tab}`} className="card p-5">
      {HINTS[tab] ? <p className="text-muted mb-2 text-sm">{HINTS[tab]}</p> : null}
      {children}
    </div>
  )
}

export default function MyPreprints() {
  const { data: ctx } = useAppContext()
  const mine = useMine()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = isTab(tabParam) ? tabParam : 'all'
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('recent')

  const subs = useMemo(() => mine.data?.submissions ?? [], [mine.data])
  const preprints = useMemo(() => mine.data?.preprints ?? [], [mine.data])
  const items = useMemo(() => toItems(subs, preprints), [subs, preprints])
  const accepted = useMemo(() => acceptedByPreprint(subs), [subs])
  // Searched once for every tab's count; only the open tab's list is sorted.
  const found = useMemo(() => items.filter((i) => matches(i, q)), [items, q])
  const counts = useMemo(() => {
    const n = { all: found.length, drafts: 0, progress: 0, posted: 0, past: 0 }
    for (const i of found) n[i.tab]++
    return n
  }, [found])
  const attention = useMemo(
    () =>
      found.filter((i) => i.kind === 'submission' && i.s.state === 'revisions_requested').length,
    [found],
  )
  const list = useMemo(
    () => sortItems(tab === 'all' ? found : found.filter((i) => i.tab === tab), sort),
    [found, tab, sort],
  )

  if (ctx && !ctx.user) {
    return (
      <SignInRequired title="My preprints" returnTo="/my">
        <p>
          Sign in to see your submissions, the decisions on them, and the preprints you have posted.
        </p>
      </SignInRequired>
    )
  }

  const setTab = (t: Tab) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (t === 'all') next.delete('tab')
        else next.set('tab', t)
        return next
      },
      { replace: true },
    )
  const claim = mine.data?.osfClaim

  return (
    <Page>
      <PageHeader
        title="My preprints"
        actions={
          <Link to="/submit/new" className="btn btn-accent">
            <FilePlus2 className="h-4 w-4" aria-hidden="true" /> New submission
          </Link>
        }
      />
      {claim ? <OsfClaimBanner claim={claim} onShow={() => setTab('posted')} /> : null}
      {mine.isLoading ? (
        <Loading label="Loading your preprints" rows={3} />
      ) : mine.error ? (
        <ErrorNote error={mine.error} />
      ) : !items.length ? (
        <Empty title="No submissions">
          Submissions you make will be listed here, with the decisions on them.{' '}
          <Link to="/submit" className="link">
            Start a submission
          </Link>
        </Empty>
      ) : (
        <>
          <Tabs
            tab={tab}
            onChange={setTab}
            counts={counts}
            attention={attention}
            panelId="my-panel"
          />
          <Toolbar q={q} setQ={setQ} sort={sort} setSort={setSort} />
          <Panel tab={tab}>
            {!list.length ? (
              <p className="text-muted py-6 text-center text-sm">
                {q.trim() ? `Nothing here matches “${q.trim()}”.` : EMPTY[tab]}
              </p>
            ) : tab === 'all' ? (
              <AllTable items={list} accepted={accepted} />
            ) : tab === 'progress' ? (
              <InProgress items={list} accepted={accepted} />
            ) : (
              <Rows items={list} accepted={accepted} />
            )}
          </Panel>
        </>
      )}
      {ctx?.user && !ctx.user.osfGuid && !mine.isLoading ? (
        <p className="text-muted mt-6 text-xs">
          Posted preprints on OSF?{' '}
          <a href={connectUrl('osf', '/my')} className="link">
            Connect your OSF account
          </a>{' '}
          and the ones you submitted there are listed here.
        </p>
      ) : null}
    </Page>
  )
}
