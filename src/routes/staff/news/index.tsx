/** Staff → News: every post, drafts first, and a button for a new one. */
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { AdminFrame, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import { newsStatus, type NewsDraft } from '~/shared/news'

export default function StaffNews() {
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<unknown>(null)
  const { data, error, isLoading } = useQuery({
    queryKey: ['admin-news'],
    queryFn: async () => (await apiGet<{ posts: NewsDraft[] }>('/api/admin/news')).posts,
  })

  return (
    <AdminFrame
      title="News"
      actions={
        <button
          type="button"
          className="btn btn-primary"
          disabled={creating}
          onClick={async () => {
            setCreating(true)
            setCreateError(null)
            try {
              const { post } = await apiPost<{ post: NewsDraft }>('/api/admin/news')
              void navigate(`/staff/news/${post.id}`)
            } catch (err) {
              setCreateError(err)
              setCreating(false)
            }
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New post
        </button>
      }
    >
      {createError ? <ErrorNote error={createError} /> : null}
      {isLoading ? <Loading /> : error ? <ErrorNote error={error} /> : null}
      {data ? (
        <Table caption="News posts" minWidth="40rem">
          <thead>
            <tr className={THEAD_ROW}>
              <th className={TH}>Title</th>
              <th className={TH}>Status</th>
              <th className={TH}>Last edited</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.map((p) => {
              const status = newsStatus(p.publishedAt)
              return (
                <tr key={p.id}>
                  <td className={TD}>
                    <Link to={`/staff/news/${p.id}`} className="link font-medium">
                      {p.title || 'Untitled post'}
                    </Link>
                    {p.authorName ? <div className="text-muted text-xs">{p.authorName}</div> : null}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {status === 'Draft' ? (
                      <span className="badge border-line bg-paper text-ink-soft">Draft</span>
                    ) : (
                      <>
                        {status} {formatDate(p.publishedAt)}
                      </>
                    )}
                  </td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>
                    {timeAgo(p.updatedAt)}
                    {p.updatedByName ? ` by ${p.updatedByName}` : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      ) : null}
    </AdminFrame>
  )
}
