/** Every email the site has sent or would have sent, with its body. */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate, Loading } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Row {
  id: string
  toAddress: string
  subject: string
  body: string
  templateName: string | null
  entityType: string | null
  entityId: string | null
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
  sentAt: string
}

const STATUS: Record<Row['status'], string> = {
  sent: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  skipped: 'border-line bg-paper text-muted',
  failed: 'border-accent-400 bg-accent-50 text-accent-700',
}

export default function EmailLog() {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-email', q, page],
    queryFn: () =>
      apiGet<{ results: Row[]; total: number; page: number; perPage: number; transport: string }>(
        `/api/admin/email?q=${encodeURIComponent(q)}&page=${page}`,
      ),
    placeholderData: keepPreviousData,
  })
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1
  return (
    <AdminFrame title="Email log" subtitle="Every notification, whether or not it was delivered.">
      {data?.transport === 'log' ? (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          Email is in log-only mode: messages are recorded here but not delivered. Switch{' '}
          <code>EMAIL_TRANSPORT</code> to <code>cloudflare</code> when the team is ready for real
          notifications.
        </p>
      ) : null}
      <div className="mb-3">
        <label htmlFor="email-q" className="sr-only">
          Search by address or subject
        </label>
        <input
          id="email-q"
          className="input max-w-md"
          placeholder="Search by address or subject"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
      </div>
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.results.length ? (
        <p className="text-muted text-sm">No email yet.</p>
      ) : (
        <>
          <ul className="card divide-line divide-y">
            {data.results.map((e) => (
              <li key={e.id} className="px-4 py-2.5 text-sm">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-baseline gap-x-3 text-left"
                  aria-expanded={openId === e.id}
                  onClick={() => setOpenId(openId === e.id ? null : e.id)}
                >
                  <span className={`badge ${STATUS[e.status]}`}>
                    {e.status === 'skipped' ? 'logged' : e.status}
                  </span>
                  <span className="text-ink min-w-0 flex-1 truncate font-medium">{e.subject}</span>
                  <span className="text-ink-soft">{e.toAddress}</span>
                  <span className="text-muted text-xs">{formatDate(e.sentAt, true)}</span>
                </button>
                {openId === e.id ? (
                  <div className="border-line bg-paper mt-2 rounded-md border p-3">
                    {e.error ? <p className="text-accent-700 mb-2 text-xs">{e.error}</p> : null}
                    <p className="text-muted mb-2 text-xs">
                      {e.templateName ?? 'no template'}
                      {e.entityType ? ` · ${e.entityType} ${e.entityId}` : ''}
                    </p>
                    {/* Our own rendered HTML (notify.ts escapes everything it inserts). */}
                    <div
                      className="prose-body text-sm"
                      dangerouslySetInnerHTML={{ __html: e.body }}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="text-muted mt-3 flex items-center justify-between text-sm">
            <span>
              {data.total} message{data.total === 1 ? '' : 's'}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Newer
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                Older
              </button>
            </span>
          </div>
        </>
      )}
    </AdminFrame>
  )
}
