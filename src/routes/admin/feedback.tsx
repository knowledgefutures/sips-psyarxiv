/**
 * Beta testing: who the testers are (added by email, one or many at once) and the notes they
 * send from the Beta testing feedback control, with the page, the element, and a snapshot.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { AdminFrame, Section, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { Badge, Segmented } from '~/components/moderation/frame'
import { Empty, ErrorNote, formatDate, Loading, Notice, timeAgo } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'

interface Tester {
  id: string
  email: string
  name: string
  lastSeenAt: string | null
  feedbackCount: number
}

interface FeedbackRow {
  id: string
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

function FeedbackList() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('new')
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-feedback', filter],
    queryFn: () =>
      apiGet<{ feedback: FeedbackRow[]; counts: Record<string, number> }>(
        `/api/admin/feedback${filter === 'all' ? '' : `?status=${filter}`}`,
      ),
  })
  const counts = data?.counts ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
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
      {isLoading ? (
        <Loading label="Loading feedback" rows={4} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.feedback.length ? (
        <Empty title="No feedback here">Notes from testers will appear here.</Empty>
      ) : (
        <ul className="space-y-3">
          {data.feedback.map((f) => (
            <li key={f.id} className="card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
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
      <Notice tone="info" className="mb-6">
        Each note records the page, the element the tester pointed to (if any) with a snapshot of
        it, their window size, and the layout look in use. View on page outlines the element; if the
        page has changed and it can no longer be found, the snapshot shows what they saw.
      </Notice>
      <div className="space-y-10">
        <FeedbackList />
        <Testers />
      </div>
    </AdminFrame>
  )
}
