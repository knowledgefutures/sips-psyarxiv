/** Every email the site has sent or would have sent, with its body. */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { Badge, Field, FilterBar } from '~/components/moderation/frame'
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, Notice } from '~/components/ui'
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

const STATUS = { sent: 'success', skipped: 'neutral', failed: 'danger' } as const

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
  return (
    <AdminFrame
      title="Email log"
      subtitle="Notifications sent by the site, whether or not they were delivered."
    >
      {data?.transport === 'log' ? (
        <Notice tone="warning" className="mb-4" title="Log-only mode">
          Messages are recorded here but not delivered. Switch <code>EMAIL_TRANSPORT</code> to{' '}
          <code>cloudflare</code> when the team is ready for real notifications.
        </Notice>
      ) : null}
      <FilterBar>
        <Field id="email-q" label="Search" grow>
          <input
            id="email-q"
            type="search"
            className="input"
            placeholder="Address or subject"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
          />
        </Field>
      </FilterBar>
      {isLoading ? (
        <Loading label="Loading the email log" rows={5} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.results.length ? (
        <Empty title={q ? 'No matching messages' : 'No messages logged'}>
          {q ? 'Try another address or subject.' : 'Notifications appear here as they are sent.'}
        </Empty>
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
                  <Badge tone={STATUS[e.status]}>
                    {e.status === 'skipped' ? 'Logged' : e.status === 'sent' ? 'Sent' : 'Failed'}
                  </Badge>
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
          <Pager page={data.page} perPage={data.perPage} total={data.total} onPage={setPage} />
        </>
      )}
    </AdminFrame>
  )
}
