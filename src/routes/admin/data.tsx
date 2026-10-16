/**
 * Bulk data: rebuild the yearly JSON Lines dumps that metascientists download from /api#bulk.
 * Each year is its own request, run one after another, so progress is visible and no single
 * request holds more than a year of records.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate, Loading } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

interface Dump {
  name: string
  year: number
  size: number
  records: number
  builtAt: string
  url: string
}

function mb(n: number): string {
  return n > 1_000_000
    ? `${(n / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(n / 1000))} KB`
}

export default function Data() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-dumps'],
    queryFn: () => apiGet<{ dumps: Dump[]; years: number[] }>('/api/admin/dumps'),
  })
  const [running, setRunning] = useState<number | null>(null)
  const [done, setDone] = useState<number[]>([])
  const [err, setErr] = useState<string | null>(null)

  const rebuild = async (years: number[]) => {
    setErr(null)
    setDone([])
    for (const y of years) {
      setRunning(y)
      try {
        await apiPost(`/api/admin/dumps/${y}`)
        setDone((d) => [...d, y])
      } catch (e) {
        setErr(`${y}: ${e instanceof Error ? e.message : String(e)}`)
        break
      }
    }
    setRunning(null)
    void qc.invalidateQueries({ queryKey: ['admin-dumps'] })
  }

  const byYear = new Map(data?.dumps.map((d) => [d.year, d]))
  const total = data?.years.length ?? 0

  return (
    <AdminFrame
      title="Data"
      subtitle={
        <>
          The bulk downloads offered on the{' '}
          <Link className="link" to="/api#bulk">
            API page
          </Link>
          : every preprint, one gzipped JSON Lines file per year first posted. Rebuild after an
          import or a batch of decisions.
        </>
      }
      actions={
        <button
          type="button"
          className="btn btn-primary"
          disabled={running != null || !total}
          onClick={() => rebuild(data!.years)}
        >
          <RefreshCw
            className={`h-4 w-4 ${running != null ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {running != null ? `Building ${running}…` : 'Rebuild all'}
        </button>
      }
    >
      {running != null || done.length ? (
        <div className="mb-4" role="status">
          <div className="text-ink-soft mb-1 text-sm">
            {done.length} of {total} years built{running != null ? `; building ${running}` : '.'}
          </div>
          <div className="bg-brand-50 h-2 overflow-hidden rounded-full">
            <div
              className="bg-brand-600 h-full transition-all"
              style={{ width: `${(done.length / Math.max(1, total)) * 100}%` }}
            />
          </div>
        </div>
      ) : null}
      {err ? (
        <p role="alert" className="text-accent-700 mb-4 text-sm">
          {err}
        </p>
      ) : null}
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-line bg-paper text-muted border-b text-xs">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Year
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Records
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Size
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Built
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {data.years.map((y) => {
                const d = byYear.get(y)
                return (
                  <tr key={y}>
                    <td className="px-4 py-2 font-medium tabular-nums">{y}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {d ? d.records.toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-2 tabular-nums">{d ? mb(d.size) : '—'}</td>
                    <td className="text-ink-soft px-4 py-2">
                      {d ? formatDate(d.builtAt, true) : 'Not built'}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <span className="inline-flex gap-1">
                        {d ? (
                          <a className="btn btn-ghost btn-sm" href={d.url}>
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />{' '}
                            <span className="sr-only">Download {y}</span>
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={running != null}
                          onClick={() => rebuild([y])}
                        >
                          {running === y ? 'Building…' : 'Rebuild'}
                        </button>
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminFrame>
  )
}
