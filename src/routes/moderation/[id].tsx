/**
 * The review screen, built for the 15-second accept (findings §1.1): the manuscript inline on
 * the left (M9), everything to compare it with on the right, a decision with nothing
 * preselected (M3), and on sending, straight on to the next submission — "the way we go
 * through email".
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Keyboard,
  Layers,
  Lock,
  MessageSquare,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { ChecklistPanel } from '~/components/moderation/ChecklistPanel'
import { DecisionPanel, type DecisionDraft } from '~/components/moderation/DecisionPanel'
import { FlagsBar } from '~/components/moderation/FlagsBar'
import { RoleGate } from '~/components/moderation/Gate'
import { languageName } from '~/components/moderation/languages'
import { Timeline } from '~/components/moderation/Timeline'
import { TrustPanel } from '~/components/moderation/TrustPanel'
import type { Review } from '~/components/moderation/types'
import { ErrorNote, formatDate, Loading, StateBadge, timeAgo } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import {
  MODERATOR_DECISIONS,
  STATES,
  type ChecklistValue,
  type SubmissionState,
} from '~/shared/workflow'

const EMPTY: DecisionDraft = { action: null, templateId: null, message: '', privateNote: '' }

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
  // OSF history: the file is on OSF behind its moderator sign-in, so it can't be embedded.
  if (/^https?:/.test(r.file.url)) {
    return (
      <div className="card text-ink-soft flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm">
        <FileText className="text-muted h-8 w-8" aria-hidden="true" />
        <p>This manuscript is on OSF. Files move over with the migration.</p>
        <a className="btn btn-secondary btn-sm" href={r.file.url} target="_blank" rel="noreferrer">
          Open on OSF <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <p className="text-muted text-xs">Needs your OSF moderator sign-in.</p>
      </div>
    )
  }
  const pdf = r.file.mime === 'application/pdf' || r.file.name?.toLowerCase().endsWith('.pdf')
  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <div className="border-line flex items-center justify-between gap-2 border-b px-3 py-2 text-sm">
        <span className="text-ink-soft flex min-w-0 items-center gap-1.5">
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{r.file.name ?? 'manuscript'}</span>
          {r.file.size ? (
            <span className="text-muted shrink-0 text-xs">{Math.round(r.file.size / 1024)} KB</span>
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
      {pdf ? (
        <iframe
          title={`Manuscript: ${r.submission.title}`}
          src={`${r.file.url}#view=FitH`}
          className="bg-paper min-h-0 w-full flex-1"
        />
      ) : (
        <div className="text-ink-soft flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm">
          <p>This file type ({r.file.mime ?? 'unknown'}) can't be shown in the browser.</p>
          <a className="btn btn-secondary btn-sm" href={r.file.url}>
            Download to read
          </a>
          <p className="text-muted text-xs">
            Word and Markdown files will render here once HTML conversion is in place.
          </p>
        </div>
      )}
    </div>
  )
}

function Changed({ on }: { on: boolean | undefined }) {
  if (!on) return null
  return (
    <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-2 align-middle">
      changed in this version
    </span>
  )
}

function Metadata({ r }: { r: Review }) {
  const s = r.submission
  const v = r.version
  return (
    <section aria-labelledby="meta-h" className="card p-4">
      <h2 id="meta-h" className="sr-only">
        Submitted metadata
      </h2>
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
          <span className="badge border-line text-muted">New preprint</span>
        )}
        {s.language !== 'en' ? (
          <span className="badge border-sky-300 bg-sky-50 text-sky-900">
            {languageName(s.language)}
          </span>
        ) : null}
        <span className="text-muted">Submitted {timeAgo(s.submittedAt)}</span>
      </div>

      <div className="text-muted mt-2 text-xs font-semibold tracking-wide uppercase">Title</div>
      <p className="text-ink font-serif text-xl leading-snug">
        {s.title}
        <Changed on={v?.changes.title} />
      </p>
      {v?.changes.title ? <p className="text-muted mt-1 text-xs">Was: {v.title}</p> : null}

      <div className="text-muted mt-3 text-xs font-semibold tracking-wide uppercase">
        Authors ({r.authors.length}) <Changed on={v?.changes.authors} />
      </div>
      <ol className="mt-1 space-y-1 text-sm">
        {r.authors.map((a, i) => (
          <li key={a.id} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-muted w-4 text-right text-xs tabular-nums">{i + 1}.</span>
            <span className="text-ink font-medium">{a.name}</span>
            {a.orcid ? (
              <a
                href={`https://orcid.org/${a.orcid}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-emerald-800 hover:underline"
              >
                ✓ ORCID
              </a>
            ) : (
              <span className="text-muted text-xs">no ORCID</span>
            )}
            {a.email ? <span className="text-ink-soft text-xs">{a.email}</span> : null}
            {a.affiliation ? <span className="text-muted text-xs">{a.affiliation}</span> : null}
          </li>
        ))}
      </ol>
      {v?.changes.authors ? (
        <p className="text-muted mt-1 text-xs">Was: {v.authors.join(', ')}</p>
      ) : null}

      <div className="text-muted mt-3 text-xs font-semibold tracking-wide uppercase">
        Abstract <Changed on={v?.changes.abstract} />
      </div>
      <p className="text-ink-soft mt-1 text-sm leading-relaxed whitespace-pre-line">
        {s.abstract || <em>No abstract.</em>}
      </p>

      {s.changeNote ? (
        <>
          <div className="text-muted mt-3 text-xs font-semibold tracking-wide uppercase">
            What changed (from the author)
          </div>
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
            : '—'}
        </dd>
        <dt className="text-muted">Keywords</dt>
        <dd className="text-ink">{s.tags.length ? s.tags.join(', ') : '—'}</dd>
        <dt className="text-muted">License</dt>
        <dd className="text-ink">{r.license?.shortName ?? r.license?.name ?? '—'}</dd>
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
              {status ? (ASSERTION[status] ?? status) : '—'}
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
        {s.publicationDoi ? (
          <>
            <dt className="text-muted">Published as</dt>
            <dd className="text-ink">{s.publicationDoi}</dd>
          </>
        ) : null}
        {r.plannedDoi ? (
          <>
            <dt className="text-muted">Version DOI</dt>
            <dd className="text-ink font-mono text-xs">{r.plannedDoi}</dd>
          </>
        ) : null}
      </dl>
    </section>
  )
}

function Discussion({ id, onPosted }: { id: string; onPosted: () => void }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!body.trim()) return
        setBusy(true)
        try {
          await apiPost(`/api/moderation/submissions/${id}/comments`, { body: body.trim() })
          setBody('')
          onPosted()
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
        placeholder="Visible to moderators only. Instead of a Slack thread: it stays with the submission."
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button className="btn btn-secondary btn-sm" disabled={busy || !body.trim()}>
        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> Post note
      </button>
    </form>
  )
}

function Crossref({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const { data, isLoading } = useQuery({
    queryKey: ['crossref', id],
    queryFn: async () => {
      const res = await fetch(`/api/moderation/submissions/${id}/crossref`, {
        credentials: 'include',
      })
      return res.text()
    },
    enabled: open,
  })
  return (
    <details className="card p-4" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="text-ink cursor-pointer text-sm font-semibold">
        What Crossref will receive
      </summary>
      <p className="text-muted mt-2 text-xs">
        The deposit this version would send when its DOI is registered. A preview: PsyArXiv's own
        Crossref deposits start at launch.
      </p>
      {isLoading ? (
        <Loading />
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
  const notice = (location.state as { notice?: string } | null)?.notice ?? null

  const {
    data: r,
    error,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['review', id],
    queryFn: () => apiGet<Review>(`/api/moderation/submissions/${id}`),
  })

  const [draft, setDraft] = useState<DecisionDraft>(EMPTY)
  const [checklist, setChecklist] = useState<Record<string, ChecklistValue>>({})
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [showKeys, setShowKeys] = useState(false)

  // Soft lock (M10): say we have it open, let go on leaving.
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

  // Prefetch the next one so it opens instantly.
  useEffect(() => {
    const next = r?.queue.nextId
    if (next)
      void qc.prefetchQuery({
        queryKey: ['review', next],
        queryFn: () => apiGet<Review>(`/api/moderation/submissions/${next}`),
      })
  }, [r?.queue.nextId, qc])

  const go = useCallback(
    (target: string | null | undefined) => target && navigate(`/moderation/${target}`),
    [navigate],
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
        setDraft((prev) => ({
          action: a,
          templateId: null,
          message: '',
          privateNote: prev.privateNote,
        }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [r, go])

  if (isLoading) return <Loading />
  if (error || !r)
    return (
      <div className="page py-8">
        <ErrorNote error={error ?? 'Not found'} />
      </div>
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
  const pending = s.state === 'pending' && !fromOsf

  const send = async () => {
    if (!draft.action) return
    setSending(true)
    setSendError(null)
    try {
      const res = await apiPost<{
        state: string
        nextId: string | null
        published: { preprintId: string; doi: string } | null
      }>(`/api/moderation/submissions/${id}/decision`, {
        action: draft.action,
        message: draft.message,
        ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
        checklist,
        ...(draft.templateId ? { templateId: draft.templateId } : {}),
      })
      const label = STATES[res.state as SubmissionState]?.label ?? res.state
      const msg = `“${s.title}” — ${label}${res.published ? ` as ${res.published.doi}` : ''}. Authors notified.`
      void qc.invalidateQueries({ queryKey: ['mod-queue'] })
      void qc.invalidateQueries({ queryKey: ['mod-summary'] })
      // Prefetched neighbours carry queue positions from before this decision: shown at once,
      // then refreshed.
      void qc.invalidateQueries({ queryKey: ['review'] })
      if (res.nextId) navigate(`/moderation/${res.nextId}`, { state: { notice: msg } })
      else navigate('/moderation', { state: { notice: `${msg} The queue is clear.` } })
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  const decidedEvent = !pending ? [...r.events].reverse().find((e) => e.toState === s.state) : null

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4">
      {notice ? (
        <div
          role="status"
          className="mb-3 rounded-md border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-900"
        >
          {notice}
        </div>
      ) : null}

      {fromOsf ? (
        <div className="border-brand-200 bg-brand-50 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed px-4 py-2 text-sm">
          <span className="text-brand-800">
            <Link to="/moderation/history" className="link mr-2 inline-flex items-center gap-1">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> OSF history
            </Link>
            {s.state === 'pending'
              ? 'Pending on OSF. OSF’s moderators decide it there until the move; read-only here.'
              : 'Decided on OSF, imported for the record. Read-only.'}
          </span>
          {r.osfUrl ? (
            <a
              className="link inline-flex items-center gap-1"
              href={r.osfUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open on OSF <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      ) : null}

      <div
        className={`mb-3 flex-wrap items-center justify-between gap-3 ${fromOsf ? 'hidden' : 'flex'}`}
      >
        <div className="flex items-center gap-3 text-sm">
          <Link
            to="/moderation"
            className="text-ink-soft hover:text-ink inline-flex items-center gap-1"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Queue
          </Link>
          {r.queue.position ? (
            <span className="text-muted tabular-nums">
              {r.queue.position} of {r.queue.total}
            </span>
          ) : null}
          <span className="flex">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!r.queue.prevId}
              onClick={() => go(r.queue.prevId)}
              aria-label="Previous submission (k)"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!r.queue.nextId}
              onClick={() => go(r.queue.nextId)}
              aria-label="Skip to next submission (j)"
            >
              Skip <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
          <span className="relative">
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
                className="border-line bg-surface absolute top-full left-0 z-20 mt-1 w-56 rounded-md border p-3 text-xs shadow-lg"
              >
                <div className="flex justify-between">
                  <span>Next / previous</span>
                  <kbd>j / k</kbd>
                </div>
                <div className="mt-1 flex justify-between">
                  <span>Choose an outcome</span>
                  <kbd>1–4</kbd>
                </div>
                <div className="mt-1 flex justify-between">
                  <span>Show these keys</span>
                  <kbd>?</kbd>
                </div>
              </div>
            ) : null}
          </span>
        </div>
        {r.claim && !r.claim.mine ? (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1 text-sm text-amber-950">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {r.claim.name} opened this{' '}
            {timeAgo(r.claim.at)}.
          </div>
        ) : null}
      </div>

      {fromOsf ? null : (
        <div className="mb-3">
          <FlagsBar r={r} onChange={() => void refetch()} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(24rem,1fr)]">
        <div className="lg:sticky lg:top-16 lg:h-[calc(100vh-5rem)]">
          <div className="h-[70vh] lg:h-full">
            <Manuscript r={r} />
          </div>
        </div>
        <div className="space-y-4">
          <Metadata r={r} />
          <TrustPanel r={r} />
          {pending ? (
            <>
              <ChecklistPanel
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
              />
            </>
          ) : (
            <section className="card p-4 text-sm">
              <div className="flex items-center gap-2">
                <StateBadge state={s.state as SubmissionState} />
                {fromOsf ? (
                  <span className="badge border-brand-200 bg-brand-50 text-brand-700">On OSF</span>
                ) : null}
                <span className="text-ink-soft">
                  {decidedEvent
                    ? `by ${decidedEvent.actorName ?? (fromOsf ? 'an OSF moderator' : 'a moderator')}, ${formatDate(decidedEvent.createdAt, true)}`
                    : fromOsf && s.decidedAt
                      ? formatDate(s.decidedAt, true)
                      : ''}
                </span>
              </div>
              {decidedEvent?.publicMessage ? (
                <div className="border-line bg-paper text-ink-soft mt-2 rounded-md border px-3 py-2 whitespace-pre-wrap">
                  <div className="text-muted mb-1 text-xs font-medium">Sent to the authors</div>
                  {decidedEvent.publicMessage}
                </div>
              ) : null}
              {s.state === 'accepted' && s.preprintId ? (
                <Link className="link mt-2 inline-block" to={`/preprint/${s.preprintId}`}>
                  View the published preprint
                </Link>
              ) : null}
            </section>
          )}
          <section aria-labelledby="record-h" className="card space-y-4 p-4">
            <h2
              id="record-h"
              className="text-muted font-sans text-sm font-semibold tracking-wide uppercase"
            >
              Record and discussion
            </h2>
            <Timeline events={r.events} />
            {fromOsf ? null : <Discussion id={id} onPosted={() => void refetch()} />}
          </section>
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
