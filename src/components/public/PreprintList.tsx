/** A paginated list of preprints for a fixed filter (an author, a subject), page in the URL. */
import { useSearchParams } from 'react-router'

import { ErrorNote } from '~/components/ui'
import { formatNumber, useSearch } from '~/lib/catalog'

import { Pagination } from './bits'
import { PreprintCard, PreprintListSkeleton } from './PreprintCard'

export function PreprintList({
  filter,
  emptyText,
}: {
  filter: Record<string, string>
  emptyText: string
}) {
  const [params, setParams] = useSearchParams()
  const page = Number(params.get('page') ?? 1) || 1
  const sort = params.get('sort') ?? 'newest'
  const q = new URLSearchParams({ ...filter, page: String(page), per_page: '20', sort })
  const { data, error, isLoading, isFetching } = useSearch(q.toString())

  const setPage = (p: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(p))
    setParams(next)
  }

  if (error) return <ErrorNote error={error} />
  return (
    <div aria-busy={isFetching}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-muted text-sm">{data ? `${formatNumber(data.total)} preprints` : ' '}</p>
        <label className="text-muted flex items-center gap-1.5 text-sm">
          Sort
          <select
            value={sort}
            onChange={(e) => {
              const next = new URLSearchParams(params)
              next.set('sort', e.target.value)
              next.delete('page')
              setParams(next)
            }}
            className="input w-auto py-1 text-sm"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
      </div>
      <div className={`card px-5 py-5 ${isFetching && data ? 'opacity-60' : ''}`}>
        {isLoading ? <PreprintListSkeleton rows={4} /> : null}
        {data && !data.results.length ? (
          <p className="text-muted py-6 text-center text-sm">{emptyText}</p>
        ) : null}
        {data?.results.map((p) => (
          <PreprintCard key={p.id} p={p} showSnippet={false} />
        ))}
      </div>
      {data ? (
        <Pagination page={page} total={data.total} perPage={data.perPage} onPage={setPage} />
      ) : null}
    </div>
  )
}
