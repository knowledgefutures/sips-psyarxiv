/**
 * Beta testing: who the testers are (added by email, one or many at once) and the notes they
 * send from the Beta testing feedback control, with the page, the element, and a snapshot.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { AdminFrame, Section, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { Badge, Segmented } from '~/components/moderation/frame'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'
import { dayToTimestamp, formatDay, localDay } from '~/lib/beta'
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
}

type Filter = 'new' | 'reviewed' | 'resolved' | 'all'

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

function FeedbackList() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('new')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [writing, setWriting] = useState(false)
  const { data: upd } = useUpdates()
  // Which update, if any, answers each note.
  const answeredBy = new Map<string, { id: string; title: string }>()
  for (const u of upd?.updates ?? [])
    for (const f of u.feedbackIds ?? []) answeredBy.set(f, { id: u.id, title: u.title })
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-feedback', filter],
    queryFn: () =>
      apiGet<{ feedback: FeedbackRow[]; counts: Record<string, number> }>(
        `/api/admin/feedback${filter === 'all' ? '' : `?status=${filter}`}`,
      ),
  })
  const counts = data?.counts ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  // A #46 link: show All if the note is filtered out, then scroll to it once it is drawn.
  const { hash } = useLocation()
  const target = /^#feedback-\d+$/.test(hash) ? Number(hash.slice('#feedback-'.length)) : null
  const [followed, setFollowed] = useState<number | null>(null)
  if (target !== followed && data) {
    setFollowed(target)
    if (target && filter !== 'all' && !data.feedback.some((f) => f.number === target)) {
      setFilter('all')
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

  return (
    <Section title="Feedback" hint="Notes from testers, newest first.">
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
        <ul className="space-y-3">
          {data.feedback.map((f) => (
            <li
              key={f.id}
              id={f.number ? `feedback-${f.number}` : undefined}
              className="card scroll-mt-20 p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <input
                    type="checkbox"
                    checked={selected.has(f.id)}
                    onChange={() => toggle(f.id)}
                    disabled={writing}
                    aria-label={`Select note ${f.number ? `#${f.number} ` : ''}from ${f.userName ?? f.userEmail ?? 'unknown'} on ${f.path}`}
                    className="self-center accent-[var(--brand)]"
                  />
                  {f.number ? (
                    <a
                      href={`#feedback-${f.number}`}
                      className="text-ink font-semibold tabular-nums hover:underline"
                    >
                      #{f.number}
                    </a>
                  ) : null}
                  <Badge tone={STATUS_TONE[f.status]}>
                    {f.status[0]!.toUpperCase() + f.status.slice(1)}
                  </Badge>
                  <Link to={f.path} className="link text-sm break-all">
                    {f.path}
                  </Link>
                </div>
                <span className="text-muted text-xs">
                  {f.userName ?? f.userEmail ?? 'Unknown'} · {formatDate(f.createdAt, true)}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start">
                {f.hasScreenshot ? (
                  <a
                    href={`/api/admin/feedback/${f.id}/screenshot`}
                    target="_blank"
                    rel="noreferrer"
                    className="border-line block shrink-0 overflow-hidden rounded-md border sm:w-56"
                  >
                    <img
                      src={`/api/admin/feedback/${f.id}/screenshot`}
                      alt={
                        f.selector
                          ? `Snapshot of the element the tester pointed to on ${f.path}`
                          : `Snapshot of ${f.path} as the tester saw it`
                      }
                      loading="lazy"
                      className="max-h-40 w-full object-contain object-left-top"
                    />
                  </a>
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-sm whitespace-pre-line">{f.note}</p>
                  {answeredBy.has(f.id) ? (
                    <p className="mt-1 text-xs text-emerald-800">
                      In the update{' '}
                      <a href={`#update-${answeredBy.get(f.id)!.id}`} className="underline">
                        {answeredBy.get(f.id)!.title}
                      </a>
                    </p>
                  ) : null}
                  {f.selector || f.elementText ? (
                    <p className="text-ink-soft mt-2 text-xs">
                      <span className="text-muted">Element: </span>
                      {f.elementText ? `“${f.elementText.slice(0, 160)}”` : 'no visible text'}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                    <Link
                      to={`${f.path}${f.path.includes('?') ? '&' : '?'}px-feedback=${f.id}`}
                      className="link"
                    >
                      View on page
                    </Link>
                    {f.selector ? (
                      <details className="text-muted">
                        <summary className="cursor-pointer">Technical details</summary>
                        <code className="mt-1 block break-all">{f.selector}</code>
                      </details>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted text-xs">
                  {[f.viewport ? `Window ${f.viewport}` : null, f.look ? `Look: ${f.look}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <div className="flex gap-1">
                  {f.status !== 'reviewed' ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setStatus(f.id, 'reviewed')}
                    >
                      Mark reviewed
                    </button>
                  ) : null}
                  {f.status !== 'resolved' ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setStatus(f.id, 'resolved')}
                    >
                      Resolve
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setStatus(f.id, 'new')}
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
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
