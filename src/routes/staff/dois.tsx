/**
 * Version DOIs that need a look: refused by Crossref or Doily, or still pending an hour after
 * they were sent. The sidebar counts them. "Send again" resends one; the preprint's DOIs panel
 * has the rest.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Badge, ModFrame, RowList, RowMeta } from '~/components/moderation/frame'
import { Empty, ErrorNote, Loading, timeAgo } from '~/components/ui'
import type { DoiMode } from '~/db/schema'
import { apiGet, apiPost } from '~/lib/api-client'

interface Row {
  preprintId: string
  version: number
  doi: string | null
  status: 'pending' | 'failed'
  mode: DoiMode | null
  error: string | null
  since: string
  title: string | null
}

export default function DoiProblems() {
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({
    queryKey: ['mod-dois'],
    queryFn: () => apiGet<{ dois: Row[] }>('/api/moderation/dois'),
    refetchInterval: 60_000,
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const retry = async (r: Row) => {
    const key = `${r.preprintId}/${r.version}`
    setBusy(key)
    setErr(null)
    try {
      await apiPost(`/api/moderation/preprints/${r.preprintId}/dois/${r.version}/retry`)
      await qc.invalidateQueries({ queryKey: ['mod-dois'] })
      void qc.invalidateQueries({ queryKey: ['mod-summary'] })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <ModFrame
      title="DOIs"
      subtitle="Version DOIs refused by Crossref or Doily, or still pending an hour after they were sent."
    >
      {err ? <ErrorNote error={err} /> : null}
      {isLoading ? (
        <Loading label="Loading DOIs" rows={3} />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.dois.length ? (
        <Empty title="Nothing needs attention">
          Every version DOI is registered or on its way.
        </Empty>
      ) : (
        <RowList>
          {data.dois.map((r) => {
            const key = `${r.preprintId}/${r.version}`
            return (
              <li key={key} className="card px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={r.status === 'failed' ? 'danger' : 'warning'}>
                        {r.status === 'failed' ? 'Refused' : 'Still pending'}
                      </Badge>
                      {r.mode && r.mode !== 'live' ? (
                        <Badge tone="neutral">
                          {r.mode === 'test' ? 'Test mode' : 'Simulated'}
                        </Badge>
                      ) : null}
                    </span>
                    <Link
                      to={`/staff/preprints/${r.preprintId}#pp-dois`}
                      className="text-ink hover:text-brand-700 mt-1 block font-serif text-lg"
                    >
                      {r.title ?? r.preprintId}
                    </Link>
                    <div className="text-muted mt-0.5 text-xs">
                      {r.preprintId} v{r.version}
                      {r.doi ? (
                        <>
                          {' · '}
                          <span className="font-mono">{r.doi}</span>
                        </>
                      ) : null}
                    </div>
                    {r.error ? <p className="text-accent-700 mt-1 text-sm">{r.error}</p> : null}
                  </div>
                  <RowMeta>
                    <div>
                      {r.status === 'failed' ? 'Last sent' : 'Waiting since'} {timeAgo(r.since)}
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm mt-2"
                      disabled={busy === key}
                      onClick={() => void retry(r)}
                    >
                      Send again
                    </button>
                  </RowMeta>
                </div>
              </li>
            )
          })}
        </RowList>
      )}
    </ModFrame>
  )
}
