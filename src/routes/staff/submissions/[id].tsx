/**
 * The review screen, built for the 15-second accept: the manuscript inline on
 * the left, everything to compare it with on the right, a decision with nothing
 * preselected, and on sending, straight on to the next submission — "the way we go
 * through email".
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Keyboard,
  Layers,
  Lock,
  MessageSquare,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'

import { DocumentPreview } from '~/components/DocumentPreview'
import { AppealPanel } from '~/components/moderation/AppealPanel'
import { ChangeDecision } from '~/components/moderation/ChangeDecision'
import { ChecklistPanel } from '~/components/moderation/ChecklistPanel'
import { checksWarning, useActiveChecks } from '~/components/moderation/checks'
import { DecisionNotice, type DecisionResult } from '~/components/moderation/DecisionNotice'
import {
  DecisionPanel,
  startDraft,
  type DecisionDraft,
} from '~/components/moderation/DecisionPanel'
import { FlagsBar } from '~/components/moderation/FlagsBar'
import {
  Badge,
  Breadcrumb,
  FieldLabel,
  Kbd,
  MessageBlock,
  Panel,
  ReviewSkeleton,
} from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { languageName } from '~/components/moderation/languages'
import { listSearch, queueQuery, withSearch } from '~/components/moderation/queue-list'
import { ReopenPanel } from '~/components/moderation/ReopenPanel'
import { Timeline } from '~/components/moderation/Timeline'
import { TrustPanel } from '~/components/moderation/TrustPanel'
import type { Review } from '~/components/moderation/types'
import { ErrorNote, formatDate, Loading, Notice, Page, StateBadge, timeAgo } from '~/components/ui'
import { ApiError, apiGet, apiPost } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'
import { useDocumentTitle } from '~/lib/title'
import { checkNotes, type ChecklistValue } from '~/shared/checks'
import type { DeclarationRecord } from '~/shared/declarations'
import { ACTIONS, MODERATOR_DECISIONS, STATES, type SubmissionState } from '~/shared/workflow'

const ASSERTION: Record<string, string> = {
  available: 'Available',
  no: 'No',
  not_applicable: 'Not applicable',
}

function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

function Manuscript({ r }: { r: Review }) {
  if (!r.file) {
    return (
      <div className="card text-muted flex h-full items-center justify-center p-8 text-sm">
        No file was uploaded.
      </div>
    )
  }
  // OSF history whose file wasn't copied (tools/osf/history-files.mjs copies them): the file is
  // on OSF behind its moderator sign-in and can't be embedded.
  if (/^https?:/.test(r.file.url)) {
    return (
      <div className="card text-ink-soft flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm">
        <FileText className="text-muted h-8 w-8" aria-hidden="true" />
        <p>This manuscript was not posted, so it remains on OSF and was not copied to PsyArXiv.</p>
        <a className="btn btn-secondary btn-sm" href={r.file.url} target="_blank" rel="noreferrer">
          Open on OSF <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <p className="text-muted text-xs">Requires an OSF moderator sign-in.</p>
      </div>
    )
  }
  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <div className="border-line flex items-center justify-between gap-2 border-b px-3 py-2 text-sm">
        <span className="text-ink-soft flex min-w-0 items-center gap-1.5">
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{r.file.name ?? 'manuscript'}</span>
          {r.file.size ? (
            <span className="text-muted shrink-0 text-xs">
              {r.file.size < 1024 ? '<1' : Math.round(r.file.size / 1024).toLocaleString('en')} KB
            </span>
          ) : null}
        </span>
        <a
          className="link inline-flex shrink-0 items-center gap-1 text-xs"
          href={r.file.url}
          target="_blank"
          rel="noreferrer"
        >
          Open full size <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
      <DocumentPreview
        url={r.file.url}
        mime={r.file.mime}
        name={r.file.name}
        title={`Manuscript: ${r.submission.title}`}
        className="min-h-0 flex-1"
      />
    </div>
  )
}

function Changed({ on }: { on: boolean | undefined }) {
  if (!on) return null
  return (
    <span className="ml-2 align-middle">
      <Badge tone="brand">changed in this version</Badge>
    </span>
  )
}

/**
 * The author list as names, in order, with emails and affiliations behind a toggle: a long
 * list stays short, and the checks below it stay put. The submitter's own
 * details are under About the submitter.
 */
/** Where an author's name here differs from their account's, for the moderator to judge. */
function AccountName({ name }: { name: string | null }) {
  if (!name) return null
  return (
    <span title="The name on this author's PsyArXiv account differs from the name given here.">
      <Badge tone="warning">Account name: {name}</Badge>
    </span>
  )
}

function Authors({ authors }: { authors: Review['authors'] }) {
  const [details, setDetails] = useState(false)
  const any = authors.some((a) => a.email || a.affiliation)
  return (
    <>
      {details ? (
        <ol className="mt-1 space-y-1 text-sm">
          {authors.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-muted w-5 text-right text-xs tabular-nums">{i + 1}.</span>
              <span className="text-ink font-medium">{a.name}</span>
              <AccountName name={a.accountName} />
              <Orcid orcid={a.orcid} />
              {a.email ? <span className="text-ink-soft text-xs">{a.email}</span> : null}
              {a.affiliation ? <span className="text-muted text-xs">{a.affiliation}</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <ol className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
          {authors.map((a, i) => (
            <li key={a.id} className="inline-flex items-baseline gap-1">
              <span className="text-muted text-xs tabular-nums">{i + 1}.</span>
              <span className="text-ink font-medium">{a.name}</span>
              <AccountName name={a.accountName} />
              <Orcid orcid={a.orcid} short />
            </li>
          ))}
        </ol>
      )}
      {any ? (
        <button
          type="button"
          className="btn-link mt-1 text-xs"
          aria-expanded={details}
          onClick={() => setDetails((d) => !d)}
        >
          {details ? 'Show names only' : 'Show emails and affiliations'}
        </button>
      ) : null}
    </>
  )
}

function Orcid({ orcid, short = false }: { orcid: string | null; short?: boolean }) {
  if (!orcid)
    return short ? (
      <span className="text-muted text-xs" title="No ORCID">
        <span aria-hidden="true">·</span>
        <span className="sr-only">no ORCID</span>
      </span>
    ) : (
      <span className="text-muted text-xs">no ORCID</span>
    )
  return (
    <a
      href={`https://orcid.org/${orcid}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-0.5 text-xs text-emerald-800 hover:underline"
      title={`ORCID ${orcid}`}
    >
      <Check className="h-3 w-3" aria-hidden="true" />
      {short ? <span className="sr-only">ORCID</span> : 'ORCID'}
    </a>
  )
}

/** A word for an earlier decision's outcome. */
const OUTCOME_LABEL: Record<string, string> = {
  accepted: 'Accepted',
  rejected: 'Rejected',
  declined: 'Declined',
  revisions_requested: 'Revisions requested',
  withdrawn: 'Withdrawn',
}

/**
 * On a new version, the decisions on the preprint's earlier versions, here and on OSF, each with
 * its message and a link to its record.
 */
function EarlierDecisions({ items }: { items: Review['earlierDecisions'] }) {
  return (
    <details className="border-line mt-3 rounded-md border px-3 py-2" open>
      <summary className="text-ink cursor-pointer text-sm font-medium">
        Earlier versions: {items.length} decision{items.length === 1 ? '' : 's'}
      </summary>
      <ul className="divide-line mt-1 divide-y text-sm">
        {items.map((d) => (
          <li key={d.id} className="py-1.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-ink font-medium">
                {d.version ? `v${d.version}` : 'Version unknown'}
              </span>
              <span className={d.replaced ? 'text-muted line-through' : 'text-ink'}>
                {OUTCOME_LABEL[d.outcome] ?? d.outcome}
              </span>
              <span className="text-muted">
                {formatDate(d.at)}
                {d.moderatorName ? `, ${d.moderatorName}` : ''}
                {d.fromOsf ? ', on OSF' : ''}
              </span>
              <Link to={d.link} className="link ml-auto text-xs">
                Open<span className="sr-only"> the version {d.version ?? ''} decision</span>
              </Link>
            </div>
            {d.message ? (
              <details className="mt-0.5">
                <summary className="text-muted cursor-pointer text-xs">Message</summary>
                <p className="text-ink-soft mt-1 text-xs whitespace-pre-line">{d.message}</p>
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Metadata({ r, fixed = false }: { r: Review; fixed?: boolean }) {
  const s = r.submission
  const v = r.version
  return (
    <Panel id="meta-h" title="Submission">
      {/* While deciding, the panel keeps one height and scrolls inside, so the checks and the
          decision below it don't move with the length of the abstract. */}
      <div
        className={fixed ? 'lg:-mr-2 lg:h-[38vh] lg:overflow-y-auto lg:pr-2' : ''}
        {...(fixed ? { tabIndex: 0, role: 'region', 'aria-label': 'Submission details' } : {})}
      >
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <StateBadge state={s.state as SubmissionState} />
          {v ? (
            <Link
              to={`/preprint/${v.preprintId}`}
              className="badge border-brand-200 bg-brand-50 text-brand-700 hover:underline"
            >
              <Layers className="h-3 w-3" aria-hidden="true" /> Version{' '}
              {s.version ?? v.currentVersion + 1} of a published preprint
            </Link>
          ) : (
            <Badge>New preprint</Badge>
          )}
          {s.language !== 'en' ? <Badge tone="info">{languageName(s.language)}</Badge> : null}
          <span className="text-muted">Submitted {timeAgo(s.submittedAt)}</span>
        </div>

        {r.earlierDecisions?.length ? <EarlierDecisions items={r.earlierDecisions} /> : null}

        <FieldLabel className="mt-3">Title</FieldLabel>
        <p className="text-ink font-serif text-xl leading-snug">
          {s.title}
          <Changed on={v?.changes.title} />
        </p>
        {v?.changes.title ? <p className="text-muted mt-1 text-xs">Was: {v.title}</p> : null}

        <FieldLabel className="mt-3">
          Authors ({r.authors.length}) <Changed on={v?.changes.authors} />
        </FieldLabel>
        <Authors authors={r.authors} />
        {v?.changes.authors ? (
          <p className="text-muted mt-1 text-xs">Was: {v.authors.join(', ')}</p>
        ) : null}

        <FieldLabel className="mt-3">
          Abstract <Changed on={v?.changes.abstract} />
        </FieldLabel>
        <p className="text-ink-soft mt-1 text-sm leading-relaxed whitespace-pre-line">
          {s.abstract || <em>No abstract.</em>}
        </p>

        {r.source === 'native' ? <Declarations record={s.declarations ?? null} /> : null}

        {s.changeNote ? (
          <>
            <FieldLabel className="mt-3">What changed (from the author)</FieldLabel>
            <p className="text-ink-soft mt-1 text-sm whitespace-pre-line">{s.changeNote}</p>
          </>
        ) : null}

        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Subjects</dt>
          <dd className="text-ink">
            {r.subjects.length
              ? r.subjects
                  .map((x) => (x.parentName ? `${x.parentName} › ${x.name}` : x.name))
                  .join('; ')
              : '–'}
          </dd>
          <dt className="text-muted">Keywords</dt>
          <dd className="text-ink">{s.tags.length ? s.tags.join(', ') : '–'}</dd>
          <dt className="text-muted">License</dt>
          <dd className="text-ink">{r.license?.shortName ?? r.license?.name ?? '–'}</dd>
          <dt className="text-muted">Conflict of interest</dt>
          <dd className="text-ink">
            {s.hasCoi == null
              ? 'Not answered'
              : s.hasCoi
                ? `Declared: ${s.coiStatement ?? ''}`
                : 'None declared'}
          </dd>
          {(
            [
              ['Data', s.dataStatus, s.dataLinks],
              ['Preregistration', s.preregStatus, s.preregLinks],
              ['Materials', s.materialsStatus, s.materialsLinks],
            ] as const
          ).map(([label, status, links]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="text-ink">
                {status ? (ASSERTION[status] ?? status) : '–'}
                {links.map((l) => (
                  <a
                    key={l}
                    className="link ml-2 text-xs break-all"
                    href={l}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {l}
                  </a>
                ))}
              </dd>
            </div>
          ))}
          {s.supplementLinks?.length ? (
            <>
              <dt className="text-muted">Supplements</dt>
              <dd className="text-ink">
                {s.supplementLinks.map((l) => (
                  <div key={`${l.label}-${l.url}`}>
                    {l.label}:{' '}
                    <a
                      className="link text-xs break-all"
                      href={l.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {l.url}
                    </a>
                  </div>
                ))}
              </dd>
            </>
          ) : null}
          {s.publicationDoi ? (
            <>
              <dt className="text-muted">Published as</dt>
              <dd className="text-ink">
                <a
                  href={doiUrl(s.publicationDoi)}
                  target="_blank"
                  rel="noreferrer"
                  className="link break-all"
                >
                  {doiUrl(s.publicationDoi)}
                </a>
              </dd>
            </>
          ) : null}
        </dl>
      </div>
    </Panel>
  )
}

function Discussion({ id, onPosted }: { id: string; onPosted: () => void }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!body.trim()) return
        setBusy(true)
        setErr(null)
        try {
          await apiPost(`/api/moderation/submissions/${id}/comments`, { body: body.trim() })
          setBody('')
          onPosted()
        } catch (e) {
          setErr(e)
        } finally {
          setBusy(false)
        }
      }}
    >
      <label htmlFor="comment" className="label">
        Ask the other moderators
      </label>
      <textarea
        id="comment"
        className="input min-h-16 text-sm"
        placeholder="Visible to moderators only. The note is kept with the submission."
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button className="btn btn-secondary btn-sm" disabled={busy || !body.trim()}>
        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> Post note
      </button>
      {err ? <ErrorNote error={err} /> : null}
    </form>
  )
}

function Crossref({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const { data, error, isLoading } = useQuery({
    queryKey: ['crossref', id],
    queryFn: async () => {
      const res = await fetch(`/api/moderation/submissions/${id}/deposit`, {
        credentials: 'include',
      })
      if (!res.ok) throw new Error(`The deposit could not be built (HTTP ${res.status}).`)
      return JSON.stringify(await res.json(), null, 2)
    },
    enabled: open,
  })
  return (
    <details className="card p-4" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="text-ink cursor-pointer text-sm font-semibold">
        What Crossref will receive
      </summary>
      <p className="text-muted mt-2 text-xs">
        The record this version sends to Doily, KF's DOI service, which writes it for Crossref. Its
        DOI is assigned when it is accepted.
      </p>
      {isLoading ? (
        <div className="mt-2">
          <Loading label="Loading the deposit" variant="block" />
        </div>
      ) : error ? (
        <div className="mt-2">
          <ErrorNote error={error} />
        </div>
      ) : data ? (
        <pre className="bg-brand-900 text-brand-50 mt-2 max-h-96 overflow-auto rounded-md p-3 text-[11px] leading-relaxed">
          {data}
        </pre>
      ) : null}
    </details>
  )
}

function ReviewScreen() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const qc = useQueryClient()
  const result = (location.state as DecisionResult | null)?.notice
    ? (location.state as DecisionResult)
    : null
  // The list this review was opened from (its tab, search and sort), which previous, next and
  // the move after a decision follow; none from elsewhere, so the whole queue.
  const [searchParams] = useSearchParams()
  const list = listSearch(searchParams, false)
  const listQuery = list ? queueQuery(searchParams) : ''
  const reviewUrl = (sid: string) => withSearch(`/api/moderation/submissions/${sid}`, listQuery)

  const {
    data: r,
    error,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['review', id, listQuery],
    queryFn: () => apiGet<Review>(reviewUrl(id)),
  })
  useDocumentTitle(r ? r.submission.title || 'Untitled submission' : null)

  const [draft, setDraft] = useState<DecisionDraft>(() => startDraft(null))
  const [shownKey, setShownKey] = useState<string | null>(null)
  const [authorChanged, setAuthorChanged] = useState(false)
  const isAdmin = !!useAppContext().data?.capabilities.isAdmin
  const checks = useActiveChecks()
  const [checklist, setChecklist] = useState<Record<string, ChecklistValue>>({})
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  // The page refetches after a flag or a note: when that brings other content than the moderator
  // opened, say so and start the decision over.
  if (r && r.contentKey !== shownKey) {
    if (shownKey) {
      setAuthorChanged(true)
      setChecklist({})
      setDraft((prev) => startDraft(null, prev.privateNote))
    }
    setShownKey(r.contentKey)
  }
  const [showKeys, setShowKeys] = useState(false)
  const keysRef = useRef<HTMLSpanElement>(null)
  // The keys popover closes on a click anywhere outside it, or on Escape.
  useEffect(() => {
    if (!showKeys) return
    const onDown = (e: MouseEvent) => {
      if (!keysRef.current?.contains(e.target as Node)) setShowKeys(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowKeys(false)
    }
    // A click in the manuscript frame never reaches this document; the window losing focus does.
    const onBlur = () => setShowKeys(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onBlur)
    }
  }, [showKeys])

  // Soft lock: say we have it open, let go on leaving.
  useEffect(() => {
    if (!r || r.submission.state !== 'pending' || r.source === 'osf') return
    void apiPost(`/api/moderation/submissions/${id}/claim`).catch(() => {})
    return () => {
      void fetch(`/api/moderation/submissions/${id}/release`, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
      })
    }
  }, [id, r?.submission.state]) // eslint-disable-line react-hooks/exhaustive-deps

  // Prefetch the neighbors so next and previous open instantly, without the skeleton.
  useEffect(() => {
    for (const other of [r?.queue.nextId, r?.queue.prevId]) {
      if (other)
        void qc.prefetchQuery({
          queryKey: ['review', other, listQuery],
          queryFn: () => apiGet<Review>(reviewUrl(other)),
        })
    }
  }, [r?.queue.nextId, r?.queue.prevId, qc, listQuery]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback(
    (target: string | null | undefined) =>
      target && navigate(withSearch(`/staff/submissions/${target}`, list)),
    [navigate, list],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !r) return
      if (e.key === 'j') go(r.queue.nextId)
      else if (e.key === 'k') go(r.queue.prevId)
      else if (e.key === '?') setShowKeys((s) => !s)
      else if (
        r.source !== 'osf' &&
        r.submission.state === 'pending' &&
        ['1', '2', '3', '4'].includes(e.key)
      ) {
        const a = MODERATOR_DECISIONS[Number(e.key) - 1]!
        setDraft((prev) => startDraft(a, prev.privateNote))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [r, go])

  if (isLoading) return <ReviewSkeleton />
  if (error || !r)
    return (
      <Page>
        <ErrorNote error={error ?? 'Not found'} />
      </Page>
    )

  const s = r.submission
  const firstAuthor = r.authors[0]?.name ?? r.submitter?.name ?? 'author'
  const vars = {
    title: s.title,
    authorName: firstAuthor,
    // Filled in by the server once the preprint exists (a new preprint has no address yet).
    url: s.preprintId
      ? `${window.location.origin}/preprint/${s.preprintId}`
      : '[link to the preprint]',
  }
  const fromOsf = r.source === 'osf'
  const appealWaiting = r.appeal?.state === 'requested'
  const appealPanel = r.appeal ? (
    <AppealPanel
      id={id}
      appeal={r.appeal}
      isAdmin={isAdmin}
      fromOsf={fromOsf}
      onDone={() => {
        void qc.invalidateQueries({ queryKey: ['mod-queue'] })
        void qc.invalidateQueries({ queryKey: ['mod-summary'] })
        void refetch()
      }}
    />
  ) : null
  const pending = s.state === 'pending' && !fromOsf

  const send = async () => {
    if (!draft.action) return
    setSending(true)
    setSendError(null)
    try {
      const res = await apiPost<{
        state: string
        nextId: string | null
        published: { preprintId: string; version: number } | null
      }>(withSearch(`/api/moderation/submissions/${id}/decision`, listQuery), {
        action: draft.action,
        message: draft.message,
        contentKey: r.contentKey,
        ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
        checklist,
        ...(draft.templateId ? { templateId: draft.templateId } : {}),
      })
      const label = STATES[res.state as SubmissionState]?.label ?? res.state
      const msg = `“${s.title}”: ${label}. Authors notified.`
      const published = res.published
      void qc.invalidateQueries({ queryKey: ['mod-queue'] })
      void qc.invalidateQueries({ queryKey: ['mod-summary'] })
      // Prefetched neighbors carry queue positions from before this decision: shown at once,
      // then refreshed.
      void qc.invalidateQueries({ queryKey: ['review'] })
      if (res.nextId) {
        navigate(withSearch(`/staff/submissions/${res.nextId}`, list), {
          state: { notice: msg, published },
        })
      } else {
        navigate(withSearch('/staff/submissions', list), {
          state: {
            notice: `${msg} ${list ? 'This list is clear.' : 'The queue is clear.'}`,
            published,
          },
        })
      }
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
      // Something moved while this was open: show the submission as it is now.
      if (e instanceof ApiError && e.statusCode === 409) void refetch()
    } finally {
      setSending(false)
    }
  }

  const decidedEvent = !pending
    ? [...r.events].reverse().find((e) => e.toState === s.state && !e.supersededBy)
    : null

  return (
    <div className="w-full max-w-[110rem] px-4 py-7 sm:px-6 lg:px-10">
      {result ? <DecisionNotice result={result} className="mb-3" /> : null}
      {authorChanged ? (
        <Notice tone="warning" className="mb-3">
          The author changed this submission since you opened it. This is how it is now.
        </Notice>
      ) : null}

      {fromOsf ? (
        <>
          <Breadcrumb to="/staff/decisions" label="Decisions">
            From OSF
          </Breadcrumb>
          <Notice
            tone="info"
            className="mb-3"
            title={s.state === 'pending' ? 'Pending on OSF' : 'Decided on OSF'}
            action={
              r.osfUrl ? (
                <a
                  className="btn btn-secondary btn-sm"
                  href={r.osfUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open on OSF <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null
            }
          >
            {s.state === 'pending'
              ? 'OSF’s moderators decide this submission on OSF until the migration. Read-only here.'
              : 'Imported for the record. Read-only.'}
          </Notice>
        </>
      ) : null}

      <div
        className={`mb-3 flex-wrap items-center justify-between gap-3 ${fromOsf ? 'hidden' : 'flex'}`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <nav aria-label="Queue" className="flex items-center">
            <span className="border-line bg-surface inline-flex items-stretch overflow-hidden rounded-md border text-sm">
              <button
                type="button"
                className="text-ink-soft hover:bg-brand-50 hover:text-ink px-2 disabled:opacity-35 disabled:hover:bg-transparent"
                disabled={!r.queue.prevId}
                onClick={() => go(r.queue.prevId)}
                aria-label="Previous submission (k)"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              {r.queue.position ? (
                <span className="border-line text-muted flex items-center border-x px-2.5 py-1 tabular-nums">
                  {r.queue.position} of {r.queue.total}
                </span>
              ) : null}
              <button
                type="button"
                className="text-ink-soft hover:bg-brand-50 hover:text-ink px-2 disabled:opacity-35 disabled:hover:bg-transparent"
                disabled={!r.queue.nextId}
                onClick={() => go(r.queue.nextId)}
                aria-label="Next submission (j)"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </span>
          </nav>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <span className="relative" ref={keysRef}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={showKeys}
                onClick={() => setShowKeys((v) => !v)}
              >
                <Keyboard className="h-4 w-4" aria-hidden="true" />{' '}
                <span className="sr-only sm:not-sr-only">Keys</span>
              </button>
              {showKeys ? (
                <div
                  role="note"
                  className="border-line bg-surface absolute top-full right-0 z-20 mt-1 w-60 space-y-1.5 rounded-md border p-3 text-xs shadow-lg"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span>Next / previous</span>
                    <span className="flex gap-1">
                      <Kbd>j</Kbd>
                      <Kbd>k</Kbd>
                    </span>
                  </div>
                  {MODERATOR_DECISIONS.map((a, i) => (
                    <div key={a} className="flex items-center justify-between gap-3">
                      <span>{ACTIONS[a].label}</span>
                      <Kbd>{i + 1}</Kbd>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3">
                    <span>Show these keys</span>
                    <Kbd>?</Kbd>
                  </div>
                </div>
              ) : null}
            </span>
            <FlagsBar
              r={r}
              onChange={() => {
                void refetch()
                // The queue's flag tabs count flags too; without this they lagged until it refetched.
                void qc.invalidateQueries({ queryKey: ['mod-queue'] })
              }}
            />
          </span>
        </div>
        {r.claim && !r.claim.mine ? (
          <Notice tone="warning" className="py-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {r.claim.name} opened this{' '}
              {timeAgo(r.claim.at)}.
            </span>
          </Notice>
        ) : null}
        {r.trust.priorDeclines?.length ? (
          // Nothing stops a declined author submitting the same work again: say so here,
          // and let the moderator judge whether this is it.
          <Notice tone="warning" className="basis-full py-1.5">
            <span className="font-medium">Previously declined.</span> This submitter had{' '}
            {r.trust.priorDeclines.length === 1
              ? 'a submission'
              : `${r.trust.priorDeclines.length} submissions`}{' '}
            declined with no resubmission:{' '}
            {r.trust.priorDeclines.map((d, i) => (
              <span key={d.id}>
                {i ? '; ' : ''}
                <Link to={`/staff/submissions/${d.id}`} className="link">
                  {d.title || '(untitled)'}
                </Link>{' '}
                ({timeAgo(d.decidedAt)})
              </span>
            ))}
            . Decline this one too if it is the same work.
          </Notice>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(24rem,1fr)]">
        <div className="lg:sticky lg:top-[calc(4rem_+_var(--banner-h,0px))] lg:h-[calc(100vh_-_5rem_-_var(--banner-h,0px))]">
          <div className="h-[70vh] lg:h-full">
            <Manuscript r={r} />
          </div>
        </div>
        <div className="space-y-4">
          <Metadata r={r} fixed={pending} />
          {/* Checks and decision sit under the metadata, so both stay in view beside the
              manuscript; the submitter's background follows. */}
          {pending ? (
            <>
              <ChecklistPanel
                checks={checks}
                value={checklist}
                onChange={setChecklist}
                previous={r.lastChecklist}
              />
              <DecisionPanel
                draft={draft}
                setDraft={setDraft}
                vars={vars}
                onSend={send}
                sending={sending}
                error={sendError}
                acceptWarning={checksWarning(checks, checklist)}
                notes={checkNotes(checks, checklist)}
              />
            </>
          ) : (
            <>
              {appealWaiting ? appealPanel : null}
              <Panel
                id="decided-h"
                title="Decision"
                className={`text-sm ${appealWaiting ? 'bg-paper text-ink-soft' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StateBadge state={s.state as SubmissionState} />
                  {fromOsf ? <Badge tone="brand">On OSF</Badge> : null}
                  <span className="text-ink-soft">
                    {decidedEvent
                      ? `by ${decidedEvent.actorName ?? (fromOsf ? 'an OSF moderator' : 'a moderator')}, ${formatDate(decidedEvent.createdAt, true)}`
                      : fromOsf && s.decidedAt
                        ? formatDate(s.decidedAt, true)
                        : ''}
                  </span>
                </div>
                {decidedEvent?.publicMessage ? (
                  <MessageBlock label="Sent to the authors">
                    {decidedEvent.publicMessage}
                  </MessageBlock>
                ) : null}
                {s.state === 'accepted' && s.preprintId ? (
                  <Link className="link mt-2 inline-block" to={`/preprint/${s.preprintId}`}>
                    View the published preprint
                  </Link>
                ) : null}
                {appealWaiting ? (
                  <p className="text-ink-soft border-line mt-3 border-t pt-3 text-xs">
                    {isAdmin
                      ? 'Answer the appeal above first. Once it is accepted or rejected, the decision can be changed here.'
                      : 'An appeal is waiting for an admin. The decision can be changed once it is answered.'}
                  </p>
                ) : r.change ? (
                  <div className="mt-3">
                    <ChangeDecision
                      key={`${s.state}-${r.contentKey}`}
                      r={r}
                      vars={vars}
                      onDone={() => {
                        void qc.invalidateQueries({ queryKey: ['mod-queue'] })
                        void qc.invalidateQueries({ queryKey: ['mod-summary'] })
                        void qc.invalidateQueries({ queryKey: ['review'] })
                        void refetch()
                      }}
                    />
                  </div>
                ) : null}
              </Panel>
              {!appealWaiting ? appealPanel : null}
            </>
          )}
          {isAdmin &&
          !fromOsf &&
          !appealWaiting &&
          (s.state === 'rejected' || s.state === 'declined') ? (
            <ReopenPanel
              id={id}
              onDone={() => {
                void qc.invalidateQueries({ queryKey: ['mod-queue'] })
                void qc.invalidateQueries({ queryKey: ['mod-summary'] })
                void refetch()
              }}
            />
          ) : null}
          <TrustPanel r={r} />
          <Panel id="record-h" title="Record and discussion">
            <div className="space-y-4">
              <Timeline events={r.events} />
              {fromOsf ? null : <Discussion id={id} onPosted={() => void refetch()} />}
            </div>
          </Panel>
          {fromOsf ? null : <Crossref id={id} />}
        </div>
      </div>
    </div>
  )
}

export default function ModerationReview() {
  const { id = '' } = useParams()
  // Keyed by submission, so moving to the next one starts with a clean decision.
  return (
    <RoleGate need="moderator">
      <ReviewScreen key={id} />
    </RoleGate>
  )
}

/** What the submitter confirmed at the latest submit, with the wording they saw. */
function Declarations({ record }: { record: DeclarationRecord | null }) {
  if (!record) {
    return (
      <p className="text-muted mt-3 text-sm">
        Declarations: none recorded (submitted before they were asked).
      </p>
    )
  }
  return (
    <details className="mt-3 text-sm">
      <summary className="text-ink cursor-pointer">
        Declarations confirmed {formatDate(record.at, true)} (wording v{record.version}
        {record.current ? '' : ', since changed'})
      </summary>
      <ol className="text-ink-soft mt-2 list-decimal space-y-1 pl-5">
        {record.statements.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ol>
    </details>
  )
}
