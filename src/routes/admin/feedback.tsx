/**
 * Beta testing: who the testers are (added by email, one or many at once) and the notes they
 * send from the Beta testing feedback control, with the page, the element, and a snapshot.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, MessageSquare, Tags, X } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router'

import { AdminFrame, Section, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import {
  applyLabel,
  LabelChip,
  LabelManager,
  NoteLabels,
  useLabels,
  type FeedbackLabel,
} from '~/components/admin/FeedbackLabels'
import { Badge, Segmented } from '~/components/moderation/frame'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { Avatar } from '~/components/UserMenu'
import { api, apiGet, apiPost } from '~/lib/api-client'
import { dayToTimestamp, formatDay, localDay } from '~/lib/beta'
import { useAppContext } from '~/lib/context'
import type { BetaUpdate } from '~/shared/beta'

interface Tester {
  id: string
  email: string
  name: string
  lastSeenAt: string | null
  feedbackCount: number
}

interface FeedbackRow {
  id: string
  number: number | null
  path: string
  selector: string | null
  elementText: string | null
  note: string
  viewport: string | null
  look: string | null
  hasScreenshot: boolean
  status: 'new' | 'reviewed' | 'resolved'
  createdAt: string
  userName: string | null
  userEmail: string | null
  comments: FeedbackComment[]
  labelIds: string[]
}

interface FeedbackComment {
  id: string
  body: string
  createdAt: string
  updatedAt: string | null
  userId: string
  userName: string | null
  userImage: string | null
}

type Filter = 'new' | 'reviewed' | 'resolved' | 'all'
type GroupBy = 'none' | 'label'

/** This viewer's grouping and closed groups, kept in this browser only. */
const GROUP_KEY = 'px-feedback-group'
const CLOSED_KEY = 'px-feedback-closed-groups'
function readStored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private windows and blocked storage: the choice just isn't remembered.
  }
}

/** A section of the list: one label's notes, notes with none, or every note when ungrouped. */
interface Group {
  key: string
  label: FeedbackLabel | null
  rows: FeedbackRow[]
}

const NO_LABEL = 'none'

const STATUS_TONE = { new: 'warning', reviewed: 'info', resolved: 'success' } as const

/** Addresses from pasted text: one per line, or separated by commas or spaces. */
function parseEmails(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()))].filter((e) =>
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e),
  )
}

function Testers() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-testers'],
    queryFn: () => apiGet<{ testers: Tester[] }>('/api/admin/testers'),
  })
  const [text, setText] = useState('')
  const [invite, setInvite] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const emails = parseEmails(text)
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-testers'] })

  const add = async () => {
    try {
      const r = await apiPost<{
        added: number
        invited: number
        failed: { email: string; error: string }[]
      }>('/api/admin/testers', { emails, sendInvitations: invite })
      const sent = r.invited
        ? `; KF Auth emailed ${r.invited} invitation${r.invited === 1 ? '' : 's'}`
        : ''
      // A failure stops the batch when it would repeat (limits, not enabled): name the first.
      const failed = r.failed.length
        ? `. Not invited: ${r.failed.length}${invite && r.failed.length + r.invited < emails.length ? ' or more' : ''} (${r.failed[0]!.error}). Tick them on the People page to try again.`
        : ''
      setMsg({
        tone: r.failed.length ? 'error' : 'success',
        text: `${r.added} tester${r.added === 1 ? '' : 's'} added${sent}${failed || '.'}`,
      })
      setText('')
      refresh()
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <Section
      title="Beta testers"
      hint={
        <>
          Testers see a Beta testing feedback control once they sign in with the address listed
          here. Each person&apos;s flag is also on the{' '}
          <Link to="/admin/people" className="link">
            People
          </Link>{' '}
          page. Add many at once below.
        </>
      }
    >
      <div className="card mb-4 p-4">
        <label htmlFor="tester-emails" className="label">
          Add testers <span className="text-muted font-normal">(one email address per line)</span>
        </label>
        <textarea
          id="tester-emails"
          className="input min-h-24 font-mono text-sm"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setMsg(null)
          }}
        />
        <label className="text-ink-soft mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} />
          Email each new tester an invitation{' '}
          <span className="text-muted">
            (a sign-in link sent by KF Auth, up to 100 at a time; people already testing are
            skipped)
          </span>
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!emails.length}
            onClick={add}
          >
            Add {emails.length ? `${emails.length} ` : ''}tester{emails.length === 1 ? '' : 's'}
            {invite ? ' and email them' : ''}
          </button>
          {msg ? (
            <span
              role="status"
              className={msg.tone === 'error' ? 'text-accent-700 text-sm' : 'text-sm'}
            >
              {msg.text}
            </span>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <Loading label="Loading testers" rows={3} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.testers.length ? (
        <p className="text-muted text-sm">No testers yet.</p>
      ) : (
        <Table caption="Beta testers">
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className={TH}>
                Email
              </th>
              <th scope="col" className={TH}>
                Last signed in
              </th>
              <th scope="col" className={TH}>
                Feedback
              </th>
              <th scope="col" className={TH}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.testers.map((t) => (
              <tr key={t.id}>
                <td className={TD}>
                  <div className="text-ink">{t.email}</div>
                  {t.name && !t.email.startsWith(`${t.name}@`) ? (
                    <div className="text-muted text-xs">{t.name}</div>
                  ) : null}
                </td>
                <td className={`${TD} text-ink-soft`}>
                  {t.lastSeenAt ? timeAgo(t.lastSeenAt) : 'Not yet'}
                </td>
                <td className={`${TD} tabular-nums`}>{t.feedbackCount}</td>
                <td className={`${TD} text-right`}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await api(`/api/admin/testers/${t.id}`, { method: 'DELETE' })
                      refresh()
                    }}
                  >
                    Remove<span className="sr-only"> {t.email}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  )
}

/** Every note by number, for linking notes to updates by typing their numbers. */
interface NoteRef {
  id: string
  number: number
  status: FeedbackRow['status']
  excerpt: string
  userName: string | null
}

function useNoteIndex() {
  return useQuery({
    queryKey: ['admin-feedback', 'index'],
    queryFn: () => apiGet<{ notes: NoteRef[] }>('/api/admin/feedback-index'),
  })
}

/** "#46" linking to the note on the list above; the list switches to All if it is filtered out. */
function NoteLink({ number }: { number: number }) {
  return (
    <Link to={{ hash: `feedback-${number}` }} className="link tabular-nums">
      #{number}
    </Link>
  )
}

/**
 * The notes an update answers, typed as numbers ("46, 47" or "#46 #47"). Each number shows its
 * note's first line, so a typo is visible before saving.
 */
function NotesField({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  const { data } = useNoteIndex()
  const notes = data?.notes
  const [text, setText] = useState<string | null>(null)
  // Fill the field from the linked notes once the index has loaded.
  if (text === null && notes) {
    const byId = new Map(notes.map((n) => [n.id, n.number]))
    setText(
      ids
        .map((id) => byId.get(id))
        .filter((n): n is number => n != null)
        .sort((a, b) => a - b)
        .join(', '),
    )
  }
  const numbers = [...new Set((text ?? '').match(/\d+/g)?.map(Number) ?? [])]
  const byNumber = new Map((notes ?? []).map((n) => [n.number, n]))
  const found = numbers.map((n) => byNumber.get(n)).filter((n): n is NoteRef => !!n)
  const missing = numbers.filter((n) => !byNumber.has(n))
  return (
    <div>
      <label htmlFor="upd-notes" className="label">
        Notes it answers <span className="text-muted font-normal">(numbers, e.g. 46, 47)</span>
      </label>
      <input
        id="upd-notes"
        className="input"
        value={text ?? ''}
        disabled={!notes}
        placeholder={notes ? '46, 47' : 'Loading notes…'}
        onChange={(e) => {
          setText(e.target.value)
          const nums = new Set(e.target.value.match(/\d+/g)?.map(Number) ?? [])
          onChange((notes ?? []).filter((n) => nums.has(n.number)).map((n) => n.id))
        }}
        aria-describedby="upd-notes-hint"
      />
      {found.length || missing.length ? (
        <ul className="mt-2 space-y-1 text-xs">
          {found.map((n) => (
            <li key={n.id} className="text-ink-soft">
              <NoteLink number={n.number} /> {n.userName ?? 'Unknown'}: {n.excerpt}
              {n.excerpt.length >= 140 ? '…' : ''}
            </li>
          ))}
          {missing.map((n) => (
            <li key={n} className="text-accent-700">
              No note #{n}.
            </li>
          ))}
        </ul>
      ) : null}
      <p id="upd-notes-hint" className="hint">
        Saving marks these notes resolved and credits whoever sent them. Ticking notes in the list
        above fills this in too.
      </p>
    </div>
  )
}

/** `date` is the update's timestamp; the form edits it as a day in the admin's time zone. */
type UpdateDraft = Pick<BetaUpdate, 'date' | 'kind' | 'title'> & {
  body: string
  place: string
  path: string
  feedbackIds: string[]
}

/** Write or edit an update. The notes it answers are chosen on the feedback list. */
function UpdateForm({
  initial,
  id,
  onDone,
}: {
  initial: UpdateDraft
  id?: string
  onDone: () => void
}) {
  const qc = useQueryClient()
  // A new update ('' date) starts on today.
  const [startDay] = useState(() => localDay(initial.date || new Date()))
  const [d, setD] = useState({ ...initial, date: startDay })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const body = {
        ...d,
        // Keep the original time unless the day was changed.
        date:
          initial.date && d.date === startDay
            ? new Date(initial.date).toISOString()
            : dayToTimestamp(d.date),
        body: d.body.trim() || null,
      }
      if (id) await api(`/api/admin/updates/${id}`, { method: 'PATCH', body })
      else await apiPost('/api/admin/updates', body)
      void qc.invalidateQueries({ queryKey: ['admin-updates'] })
      void qc.invalidateQueries({ queryKey: ['admin-feedback'] })
      void qc.invalidateQueries({ queryKey: ['beta-updates'] })
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="upd-date" className="label">
            Date
          </label>
          <input
            id="upd-date"
            type="date"
            className="input"
            value={d.date}
            onChange={(e) => setD({ ...d, date: e.target.value })}
          />
        </div>
        <fieldset>
          <legend className="label">Kind</legend>
          <div className="flex gap-3 pt-2 text-sm">
            {(['fix', 'answer'] as const).map((k) => (
              <label key={k} className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name="upd-kind"
                  checked={d.kind === k}
                  onChange={() => setD({ ...d, kind: k })}
                />
                {k === 'fix' ? 'Changed' : 'Answered'}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div>
        <label htmlFor="upd-title" className="label">
          {d.kind === 'answer' ? 'The question, in one line' : 'What changed, in one line'}
        </label>
        <input
          id="upd-title"
          className="input"
          value={d.title}
          onChange={(e) => setD({ ...d, title: e.target.value })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="upd-place" className="label">
            Where <span className="text-muted font-normal">(e.g. Submission form, Subjects)</span>
          </label>
          <input
            id="upd-place"
            className="input"
            value={d.place}
            onChange={(e) => setD({ ...d, place: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="upd-path" className="label">
            Link <span className="text-muted font-normal">(a path, e.g. /submit)</span>
          </label>
          <input
            id="upd-path"
            className="input"
            value={d.path}
            placeholder="/"
            onChange={(e) => setD({ ...d, path: e.target.value })}
          />
        </div>
      </div>
      <div>
        <label htmlFor="upd-body" className="label">
          {d.kind === 'answer' ? (
            'The answer'
          ) : (
            <>
              More detail <span className="text-muted font-normal">(optional)</span>
            </>
          )}
        </label>
        <textarea
          id="upd-body"
          className="input min-h-20 text-sm"
          value={d.body}
          onChange={(e) => setD({ ...d, body: e.target.value })}
        />
        <p className="hint">
          Testers see this and the names of whoever flagged it, never their notes. Write it so it
          doesn&apos;t quote them.
        </p>
      </div>
      <NotesField ids={d.feedbackIds} onChange={(ids) => setD({ ...d, feedbackIds: ids })} />
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!d.title.trim() || !d.date || (d.kind === 'answer' && !d.body.trim()) || saving}
          onClick={save}
        >
          {saving ? 'Saving…' : id ? 'Save update' : 'Publish update'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function useUpdates() {
  return useQuery({
    queryKey: ['admin-updates'],
    queryFn: () => apiGet<{ updates: BetaUpdate[] }>('/api/admin/updates'),
  })
}

function Updates() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useUpdates()
  const { data: index } = useNoteIndex()
  const numberOf = new Map((index?.notes ?? []).map((n) => [n.id, n.number]))
  const [editing, setEditing] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const remove = async (id: string) => {
    await api(`/api/admin/updates/${id}`, { method: 'DELETE' })
    void qc.invalidateQueries({ queryKey: ['admin-updates'] })
    void qc.invalidateQueries({ queryKey: ['beta-updates'] })
  }
  return (
    <Section
      title="Updates"
      hint={
        <>
          What testers see on{' '}
          <Link to="/beta/updates" className="link">
            Beta testing updates
          </Link>
          , newest first. Link notes by typing their numbers, or tick them in the list above and
          choose Write an update there.
        </>
      }
    >
      {creating ? (
        <div className="mb-3">
          <UpdateForm
            initial={{
              date: '',
              kind: 'fix',
              title: '',
              body: '',
              place: '',
              path: '',
              feedbackIds: [],
            }}
            onDone={() => setCreating(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-sm mb-3"
          onClick={() => setCreating(true)}
        >
          Write an update
        </button>
      )}
      {isLoading ? (
        <Loading label="Loading updates" rows={3} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.updates.length ? (
        <p className="text-muted text-sm">No updates yet.</p>
      ) : (
        <ul className="space-y-2">
          {data.updates.map((u) =>
            editing === u.id ? (
              <li key={u.id} id={`update-${u.id}`} className="scroll-mt-20">
                <UpdateForm
                  id={u.id}
                  initial={{
                    ...u,
                    body: u.body ?? '',
                    place: u.place ?? '',
                    path: u.path ?? '',
                    feedbackIds: u.feedbackIds ?? [],
                  }}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li
                key={u.id}
                id={`update-${u.id}`}
                className="card flex scroll-mt-20 flex-wrap items-start justify-between gap-3 p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2 text-sm">
                    <span className="text-muted tabular-nums">{formatDay(u.date)}</span>
                    <Badge tone={u.kind === 'fix' ? 'success' : 'info'}>
                      {u.kind === 'fix' ? 'Changed' : 'Answered'}
                    </Badge>
                    <span className="text-ink font-medium">{u.title}</span>
                  </div>
                  <p className="text-muted mt-1 flex flex-wrap gap-x-1.5 text-xs">
                    {u.feedbackIds?.length ? (
                      <>
                        <span>Answers</span>
                        {u.feedbackIds
                          .map((id) => numberOf.get(id))
                          .filter((n): n is number => n != null)
                          .sort((a, b) => a - b)
                          .map((n) => (
                            <NoteLink key={n} number={n} />
                          ))}
                        <span>· flagged by {u.credits.join(', ')}</span>
                      </>
                    ) : (
                      <span>No notes linked</span>
                    )}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditing(u.id)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void remove(u.id)}
                  >
                    Delete<span className="sr-only"> {u.title}</span>
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </Section>
  )
}

/**
 * A note's screenshot as a thumbnail. Hovering or focusing it shows it large, its top level
 * with the thumbnail and its left edge just past it; moved up only as far as it must be to
 * stay on screen.
 */
function Thumb({ f }: { f: FeedbackRow }) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [broken, setBroken] = useState(false)
  if (!f.hasScreenshot || broken) return <span className="h-6 w-10" aria-hidden="true" />
  const src = `/api/admin/feedback/${f.id}/screenshot`
  const show = (e: { currentTarget: Element }) => setAt(e.currentTarget.getBoundingClientRect())
  const hide = () => setAt(null)
  let style: CSSProperties = {}
  if (at) {
    // Fit within 640 px wide and 70% of the window high, keeping the picture's proportions.
    const maxW = Math.min(640, window.innerWidth - at.right - 24)
    const maxH = window.innerHeight * 0.7
    const scale = size ? Math.min(1, maxW / size.w, maxH / size.h) : 1
    const h = size ? size.h * scale : 0
    style = {
      left: at.right + 8,
      top: Math.max(8, Math.min(at.top, window.innerHeight - h - 8)),
      width: size ? size.w * scale : maxW,
      visibility: size ? 'visible' : 'hidden',
    }
  }
  return (
    <>
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className="border-line block h-6 w-10 overflow-hidden rounded border"
      >
        <img
          src={src}
          alt={`Snapshot for note #${f.number}; opens full size`}
          loading="lazy"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover object-left-top"
        />
      </a>
      {at
        ? createPortal(
            <img
              src={src}
              alt=""
              onLoad={(e) =>
                setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
              }
              className="border-line bg-surface pointer-events-none fixed z-50 rounded-md border shadow-lg"
              style={style}
            />,
            document.body,
          )
        : null}
    </>
  )
}

/** One comment: who and when on top, the text below; its author can edit or delete it. */
function CommentItem({ cm, mine }: { cm: FeedbackComment; mine: boolean }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(cm.body)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/admin/feedback/comments/${cm.id}`, { method: 'PATCH', body: { body } })
      await qc.invalidateQueries({ queryKey: ['admin-feedback'] })
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    await api(`/api/admin/feedback/comments/${cm.id}`, { method: 'DELETE' })
    void qc.invalidateQueries({ queryKey: ['admin-feedback'] })
  }
  const edited = cm.updatedAt && cm.updatedAt !== cm.createdAt
  return (
    <li className="flex gap-2">
      <Avatar name={cm.userName ?? '?'} image={cm.userImage} size={20} />
      <div className="min-w-0 flex-1">
        <div className="text-muted flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="text-ink font-medium">{cm.userName ?? 'Unknown'}</span>
          <span>
            {formatDate(cm.createdAt, true)}
            {edited ? ' (edited)' : ''}
          </span>
          {mine && !editing ? (
            <>
              <button
                type="button"
                className="hover:text-ink cursor-pointer underline"
                onClick={() => {
                  setBody(cm.body)
                  setEditing(true)
                }}
              >
                Edit<span className="sr-only"> your comment</span>
              </button>
              <button
                type="button"
                className="hover:text-ink cursor-pointer underline"
                onClick={() => void remove()}
              >
                Delete<span className="sr-only"> your comment</span>
              </button>
            </>
          ) : null}
        </div>
        {editing ? (
          <div className="mt-1 space-y-2">
            <label htmlFor={`edit-${cm.id}`} className="sr-only">
              Edit your comment
            </label>
            <textarea
              id={`edit-${cm.id}`}
              className="input min-h-16 text-sm"
              value={body}
              autoFocus
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && body.trim()) void save()
                if (e.key === 'Escape') setEditing(false)
              }}
            />
            {error ? <ErrorNote error={error} /> : null}
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!body.trim() || busy}
                onClick={() => void save()}
              >
                {busy ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="text-ink text-sm whitespace-pre-line">{cm.body}</p>
        )}
      </div>
    </li>
  )
}

/** Admins' planning comments on one note. Testers never see them. */
function Comments({ f, meId }: { f: FeedbackRow; meId: string | undefined }) {
  const qc = useQueryClient()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const post = async () => {
    setBusy(true)
    setError(null)
    try {
      await apiPost(`/api/admin/feedback/${f.id}/comments`, { body })
      setBody('')
      await qc.invalidateQueries({ queryKey: ['admin-feedback'] })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      {f.comments.length ? (
        <ul className="mb-3 space-y-2">
          {f.comments.map((cm) => (
            <CommentItem key={cm.id} cm={cm} mine={cm.userId === meId} />
          ))}
        </ul>
      ) : null}
      <label htmlFor={`comment-${f.id}`} className="sr-only">
        Comment on note #{f.number}
      </label>
      <textarea
        id={`comment-${f.id}`}
        className={`input text-sm ${body ? 'min-h-16' : 'min-h-9'}`}
        rows={1}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && body.trim()) void post()
          if (e.key === 'Escape') setBody('')
        }}
        placeholder="Add a comment (only visible to admins)"
      />
      {error ? <ErrorNote error={error} /> : null}
      {body.trim() ? (
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void post()}
          >
            {busy ? 'Saving…' : 'Comment'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBody('')}>
            Cancel
          </button>
          <span className="text-muted text-xs">⌘ Enter to post</span>
        </div>
      ) : null}
    </div>
  )
}

const STATUS_LABEL = { new: 'New', reviewed: 'Reviewed', resolved: 'Resolved' } as const

/** Does a note match the filter text? "#46" or "46" matches the number; words match anywhere. */
function matches(f: FeedbackRow, q: string): boolean {
  const t = q.trim().toLowerCase()
  if (!t) return true
  if (/^#?\d+$/.test(t)) return f.number === Number(t.replace('#', ''))
  return [f.note, f.path, f.userName, f.userEmail, f.elementText, ...f.comments.map((c) => c.body)]
    .filter(Boolean)
    .some((s) => s!.toLowerCase().includes(t))
}

/**
 * Columns shared by every row and its open panel, so the note, its details and its comments
 * all start on one left edge: select, number, status, snapshot, then the note.
 */
const ROW_GRID = 'grid grid-cols-[1rem_2.25rem_4.75rem_2.5rem_minmax(0,1fr)] gap-x-2'

/** Label and value in an open row's details. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  )
}

function FeedbackList() {
  const qc = useQueryClient()
  const me = useAppContext().data?.user?.id
  const [filter, setFilter] = useState<Filter>('new')
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [writing, setWriting] = useState(false)
  const [managing, setManaging] = useState(false)
  /** A label id, or NO_LABEL for notes without one. */
  const [labelFilter, setLabelFilter] = useState<string | null>(null)
  const [groupBy, setGroupByState] = useState<GroupBy>(() =>
    readStored<GroupBy>(GROUP_KEY, 'none') === 'label' ? 'label' : 'none',
  )
  const [closed, setClosedState] = useState<Set<string>>(
    () => new Set(readStored<string[]>(CLOSED_KEY, [])),
  )
  const setGroupBy = (g: GroupBy) => {
    setGroupByState(g)
    writeStored(GROUP_KEY, g)
  }
  const setClosed = (next: Set<string>) => {
    setClosedState(next)
    writeStored(CLOSED_KEY, [...next])
  }
  const { data: labels = [] } = useLabels()
  const labelById = new Map(labels.map((l) => [l.id, l]))
  const { data: upd } = useUpdates()
  // Which update, if any, answers each note.
  const answeredBy = new Map<string, { id: string; title: string }>()
  for (const u of upd?.updates ?? [])
    for (const f of u.feedbackIds ?? []) answeredBy.set(f, { id: u.id, title: u.title })
  const flip = (set: Set<string>, id: string) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-feedback', filter],
    queryFn: () =>
      apiGet<{ feedback: FeedbackRow[]; counts: Record<string, number> }>(
        `/api/admin/feedback${filter === 'all' ? '' : `?status=${filter}`}`,
      ),
  })
  const counts = data?.counts ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  // Labels that no longer exist (deleted a moment ago) are left out everywhere.
  const known = (f: FeedbackRow) => f.labelIds.filter((id) => labelById.has(id))
  const rows = (data?.feedback ?? []).filter(
    (f) =>
      matches(f, q) &&
      (!labelFilter ||
        (labelFilter === NO_LABEL ? !known(f).length : f.labelIds.includes(labelFilter))),
  )

  // Grouped by label: a section per label among the notes shown, in the labels' order, then
  // the notes with none. A note with two labels is in both sections.
  const groups: Group[] =
    groupBy === 'label'
      ? [
          ...labels.map((l) => ({
            key: l.id,
            label: l,
            rows: rows.filter((f) => f.labelIds.includes(l.id)),
          })),
          { key: NO_LABEL, label: null, rows: rows.filter((f) => !known(f).length) },
        ].filter((g) => g.rows.length)
      : [{ key: 'all', label: null, rows }]

  // A #46 link: show All if the note is filtered out, open it, and scroll to it once drawn.
  const { hash } = useLocation()
  const target = /^#feedback-\d+$/.test(hash) ? Number(hash.slice('#feedback-'.length)) : null
  const [followed, setFollowed] = useState<number | null>(null)
  if (target !== followed && data) {
    const note = data.feedback.find((f) => f.number === target)
    // Not in this view: switch to All and try again when it has loaded.
    if (target && !note && filter !== 'all') setFilter('all')
    else {
      setFollowed(target)
      if (note) {
        setOpen((o) => new Set(o).add(note.id))
        setQ('')
        setLabelFilter(null)
        // Open the section it is first drawn in.
        const first = known(note)[0] ?? NO_LABEL
        if (groupBy === 'label' && closed.has(first)) {
          const next = new Set(closed)
          next.delete(first)
          setClosed(next)
        }
      }
    }
  }
  const shown = !!target && !!data?.feedback.some((f) => f.number === target)
  useEffect(() => {
    if (shown) document.getElementById(`feedback-${target}`)?.scrollIntoView({ block: 'start' })
  }, [shown, target])

  const setStatus = async (id: string, status: FeedbackRow['status']) => {
    await api(`/api/admin/feedback/${id}`, { method: 'PATCH', body: { status } })
    void qc.invalidateQueries({ queryKey: ['admin-feedback'] })
  }
  const allShown = rows.length > 0 && rows.every((f) => selected.has(f.id))
  const filterLabel = labelFilter && labelFilter !== NO_LABEL ? labelById.get(labelFilter) : null
  // Each note's row carries its #46 anchor once, in the first section it appears in.
  const anchored = new Set<string>()

  const renderRow = (f: FeedbackRow) => {
    const isOpen = open.has(f.id)
    const update = answeredBy.get(f.id)
    const who = f.userName ?? f.userEmail ?? 'Unknown'
    const noteLabels = known(f).map((id) => labelById.get(id)!)
    const anchor = f.number && !anchored.has(f.id) ? `feedback-${f.number}` : undefined
    anchored.add(f.id)
    return (
      <li key={f.id} id={anchor} className="scroll-mt-20 text-sm">
        <div
          className={`${ROW_GRID} group cursor-pointer px-3 py-2`}
          onClick={(e) => {
            if ((e.target as Element).closest('a, button, input, label, textarea, select')) return
            if (window.getSelection()?.toString()) return
            setOpen((o) => flip(o, f.id))
          }}
        >
          <input
            type="checkbox"
            checked={selected.has(f.id)}
            onChange={() => setSelected((s) => flip(s, f.id))}
            disabled={writing}
            aria-label={`Select note #${f.number}`}
            className="mt-1 self-start accent-[var(--brand)]"
          />
          <span className="text-muted pt-px text-xs tabular-nums">#{f.number}</span>
          <span>
            <Badge tone={STATUS_TONE[f.status]}>{STATUS_LABEL[f.status]}</Badge>
          </span>
          <Thumb f={f} />
          <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-ink whitespace-pre-line">{f.note}</p>
              {noteLabels.length ? (
                <p className="mt-1 flex flex-wrap gap-1">
                  <span className="sr-only">Labels: </span>
                  {noteLabels.map((l) => (
                    <LabelChip
                      key={l.id}
                      label={l}
                      onClick={() => setLabelFilter(l.id)}
                      title={`Show only notes labelled ${l.name}`}
                    />
                  ))}
                </p>
              ) : null}
              <p className="text-muted mt-0.5 text-xs">
                <span title={f.userEmail ?? undefined}>{who}</span> ·{' '}
                <span title={formatDate(f.createdAt, true)}>{timeAgo(f.createdAt)}</span> ·{' '}
                <Link to={f.path} className="hover:text-ink break-all underline">
                  {f.path}
                </Link>
                {update ? (
                  <>
                    {' '}
                    ·{' '}
                    <a
                      href={`#update-${update.id}`}
                      className="text-emerald-800 underline"
                      title={update.title}
                    >
                      In an update
                    </a>
                  </>
                ) : null}
              </p>
            </div>
            {/* Fixed slots, so each action sits in the same place on every row. */}
            <div className="grid shrink-0 grid-cols-[2.5rem_6.25rem_5.5rem_4.75rem] items-start justify-items-end">
              <span className="flex items-center gap-1 pt-1.5">
                {f.comments.length ? (
                  <span
                    className="text-muted inline-flex items-center gap-0.5 text-xs"
                    title={`${f.comments.length} comment${f.comments.length === 1 ? '' : 's'}`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    {f.comments.length}
                    <span className="sr-only"> comment{f.comments.length === 1 ? '' : 's'}</span>
                  </span>
                ) : null}
              </span>
              {/* The whole row opens the note; this button says so, lighting up on hover. */}
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen((o) => flip(o, f.id))}
                className={`btn btn-sm gap-1 ${
                  isOpen
                    ? 'btn-secondary'
                    : 'btn-ghost text-muted group-hover:bg-brand-50 group-hover:text-brand-700'
                }`}
              >
                Details
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
                <span className="sr-only"> and comments for note #{f.number}</span>
              </button>
              {f.status === 'new' ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void setStatus(f.id, 'reviewed')}
                >
                  Reviewed<span className="sr-only"> note #{f.number}</span>
                </button>
              ) : (
                <span />
              )}
              {f.status === 'resolved' ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void setStatus(f.id, 'new')}
                >
                  Reopen<span className="sr-only"> note #{f.number}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void setStatus(f.id, 'resolved')}
                >
                  Resolve<span className="sr-only"> note #{f.number}</span>
                </button>
              )}
            </div>
          </div>
        </div>
        {isOpen ? (
          <div className={`${ROW_GRID} px-3 pb-3`}>
            <div className="bg-paper border-line col-start-5 space-y-4 rounded-md border p-3">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 text-xs">
                <Detail label="Labels">
                  <NoteLabels
                    noteId={f.id}
                    number={f.number}
                    labelIds={f.labelIds}
                    labels={labels}
                  />
                </Detail>
                {f.elementText || f.selector ? (
                  <Detail label="Element">
                    {f.elementText ? `“${f.elementText.slice(0, 160)}”` : 'No visible text'}
                  </Detail>
                ) : null}
                {f.selector ? (
                  <Detail label="Selector">
                    <code className="break-all">{f.selector}</code>
                  </Detail>
                ) : null}
                {f.viewport || f.look ? (
                  <Detail label="Window">
                    {[f.viewport, f.look ? `${f.look} look` : null].filter(Boolean).join(', ')}
                  </Detail>
                ) : null}
                <Detail label="Sent">
                  {who}
                  {f.userEmail && f.userName ? ` (${f.userEmail})` : ''},{' '}
                  {formatDate(f.createdAt, true)}
                </Detail>
                <Detail label="Page">
                  <Link
                    to={`${f.path}${f.path.includes('?') ? '&' : '?'}px-feedback=${f.id}`}
                    className="link"
                  >
                    View on page, with the element outlined
                  </Link>
                </Detail>
                {update ? (
                  <Detail label="Update">
                    <a href={`#update-${update.id}`} className="link">
                      {update.title}
                    </a>
                  </Detail>
                ) : null}
              </dl>
              <section aria-label={`Comments on note #${f.number}`}>
                <h3 className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase">
                  Comments
                </h3>
                <Comments f={f} meId={me} />
              </section>
            </div>
          </div>
        ) : null}
      </li>
    )
  }

  return (
    <Section
      title="Feedback"
      hint="Notes from testers, newest first. Click a note for its details, labels and comments."
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented<Filter>
          label="Status"
          value={filter}
          onChange={setFilter}
          options={[
            { key: 'new', label: 'New', count: counts['new'] ?? 0 },
            { key: 'reviewed', label: 'Reviewed', count: counts['reviewed'] ?? 0 },
            { key: 'resolved', label: 'Resolved', count: counts['resolved'] ?? 0 },
            { key: 'all', label: 'All', count: total },
          ]}
        />
        <div className="mb-4 min-w-48 flex-1">
          <label htmlFor="fb-filter" className="sr-only">
            Filter notes
          </label>
          <input
            id="fb-filter"
            type="search"
            className="input py-1.5 text-sm"
            placeholder="Filter: #46, words, a page, a tester"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <div className="-mt-1 mb-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted text-xs">Group by</span>
        <div className="-mb-4">
          <Segmented<GroupBy>
            label="Group by"
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { key: 'none', label: 'None' },
              { key: 'label', label: 'Label' },
            ]}
          />
        </div>
        <button
          type="button"
          aria-expanded={managing}
          className={`btn btn-sm gap-1 ${managing ? 'btn-secondary' : 'btn-ghost'}`}
          onClick={() => setManaging((m) => !m)}
        >
          <Tags className="h-3.5 w-3.5" aria-hidden="true" />
          {managing ? 'Done with labels' : 'Edit labels'}
        </button>
        {labelFilter ? (
          <span className="flex items-center gap-1.5 text-xs">
            <span className="text-muted">Showing</span>
            {filterLabel ? <LabelChip label={filterLabel} /> : <span>notes with no label</span>}
            <button
              type="button"
              className="btn btn-ghost btn-sm px-1.5"
              onClick={() => setLabelFilter(null)}
              aria-label="Show notes with any label"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </div>
      {managing ? <LabelManager labels={labels} /> : null}
      {selected.size ? (
        <div className="sticky top-16 z-10 mb-3">
          {writing ? (
            <UpdateForm
              initial={{
                date: '',
                kind: 'fix',
                title: '',
                body: '',
                place: '',
                path: '',
                feedbackIds: [...selected],
              }}
              onDone={() => {
                setWriting(false)
                setSelected(new Set())
              }}
            />
          ) : (
            <div className="card flex flex-wrap items-center gap-3 p-3 text-sm">
              <span>
                {selected.size} note{selected.size === 1 ? '' : 's'} selected
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setWriting(true)}
              >
                Write an update
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  for (const id of selected) void setStatus(id, 'reviewed')
                  setSelected(new Set())
                }}
              >
                Mark reviewed
              </button>
              {labels.length ? (
                <>
                  <BulkLabelSelect
                    label="Add label"
                    labels={labels}
                    onPick={(id) => void applyLabel(qc, [...selected], id, true)}
                  />
                  <BulkLabelSelect
                    label="Remove label"
                    labels={labels}
                    onPick={(id) => void applyLabel(qc, [...selected], id, false)}
                  />
                </>
              ) : null}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelected(new Set())}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      ) : null}
      {isLoading ? (
        <Loading label="Loading feedback" rows={4} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.feedback.length ? (
        <Empty title="No feedback here">Notes from testers will appear here.</Empty>
      ) : (
        <div className="card overflow-hidden">
          <div className="border-line text-muted flex items-center gap-2 border-b px-3 py-1.5 text-xs">
            <input
              type="checkbox"
              checked={allShown}
              onChange={() =>
                setSelected((s) => {
                  const next = new Set(s)
                  for (const f of rows) {
                    if (allShown) next.delete(f.id)
                    else next.add(f.id)
                  }
                  return next
                })
              }
              aria-label="Select all notes shown"
              className="accent-[var(--brand)]"
            />
            <span>
              {rows.length === data.feedback.length
                ? `${rows.length} notes`
                : `${rows.length} of ${data.feedback.length} notes`}
            </span>
          </div>
          {!rows.length ? (
            <p className="text-muted px-3 py-6 text-center text-sm">
              {q ? `No notes match “${q}”.` : 'No notes here.'}
            </p>
          ) : null}
          {groupBy === 'none' ? (
            <ul className="divide-line divide-y">{rows.map(renderRow)}</ul>
          ) : (
            groups.map((g) => {
              const isClosed = closed.has(g.key)
              const name = g.label?.name ?? 'No label'
              return (
                <section key={g.key} aria-label={`${name}, ${g.rows.length} notes`}>
                  <h3 className="border-line bg-paper border-b">
                    <button
                      type="button"
                      aria-expanded={!isClosed}
                      onClick={() => setClosed(flip(closed, g.key))}
                      className="hover:bg-brand-50 flex w-full items-center gap-2 px-3 py-1.5 text-left font-sans text-sm"
                    >
                      <ChevronRight
                        className={`text-muted h-3.5 w-3.5 transition-transform ${isClosed ? '' : 'rotate-90'}`}
                        aria-hidden="true"
                      />
                      {g.label ? (
                        <LabelChip label={g.label} />
                      ) : (
                        <span className="text-muted">No label</span>
                      )}
                      <span className="text-muted text-xs tabular-nums">{g.rows.length}</span>
                    </button>
                  </h3>
                  {isClosed ? null : (
                    <ul className="divide-line border-line divide-y border-b">
                      {g.rows.map(renderRow)}
                    </ul>
                  )}
                </section>
              )
            })
          )}
        </div>
      )}
    </Section>
  )
}

/** A select in the bulk bar that applies its choice at once and resets. */
function BulkLabelSelect({
  label,
  labels,
  onPick,
}: {
  label: string
  labels: FeedbackLabel[]
  onPick: (id: string) => void
}) {
  return (
    <select
      aria-label={`${label} to the selected notes`}
      className="input w-auto py-1 text-sm"
      value=""
      onChange={(e) => {
        if (e.target.value) onPick(e.target.value)
      }}
    >
      <option value="">{label}…</option>
      {labels.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  )
}

export default function FeedbackAdmin() {
  return (
    <AdminFrame
      title="Beta feedback"
      subtitle="Testers and the notes they send from the Beta testing feedback control."
    >
      <div className="space-y-10">
        <FeedbackList />
        <Updates />
        <Testers />
      </div>
    </AdminFrame>
  )
}
