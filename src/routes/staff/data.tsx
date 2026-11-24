/**
 * Bulk data: rebuild the yearly JSON Lines dumps that metascientists download from /api#bulk.
 * Each year is its own request, run one after another, so progress is visible and no single
 * request holds more than a year of records. Also the search index, rebuilt in slices after the
 * database has been loaded from elsewhere.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate, Loading, Notice } from '~/components/ui'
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
      title="Bulk data"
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
        <Notice tone="error" className="mb-4">
          {err}
        </Notice>
      ) : null}
      {isLoading ? (
        <Loading label="Loading the bulk files" rows={4} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <Table caption="Bulk download files by year">
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className={TH}>
                Year
              </th>
              <th scope="col" className={TH}>
                Records
              </th>
              <th scope="col" className={TH}>
                Size
              </th>
              <th scope="col" className={TH}>
                Built
              </th>
              <th scope="col" className={`${TH} text-right`}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.years.map((y) => {
              const d = byYear.get(y)
              return (
                <tr key={y}>
                  <td className={`${TD} font-medium tabular-nums`}>{y}</td>
                  <td className={`${TD} tabular-nums`}>{d ? d.records.toLocaleString() : '–'}</td>
                  <td className={`${TD} tabular-nums`}>{d ? mb(d.size) : '–'}</td>
                  <td className={`${TD} text-ink-soft`}>
                    {d ? formatDate(d.builtAt, true) : 'Not built'}
                  </td>
                  <td className={`${TD} text-right`}>
                    <span className="inline-flex gap-1">
                      {d ? (
                        <a className="icon-btn" href={d.url} aria-label={`Download ${y}`}>
                          <Download className="h-4 w-4" aria-hidden="true" />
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
        </Table>
      )}
      <SearchIndex />
    </AdminFrame>
  )
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Waits before each try of a refused slice: D1 turns a busy database away for a few seconds. */
const RETRY_WAITS = [2_000, 5_000, 10_000, 20_000, 30_000]

/**
 * Rebuild `preprints_fts` from the catalog, slice by slice, after a database was loaded. A pause
 * between slices keeps D1 from refusing the database as overloaded; a refused slice is tried again,
 * and a rebuild that stops anyway resumes from where it stopped.
 */
function SearchIndex() {
  const [running, setRunning] = useState(false)
  const [indexed, setIndexed] = useState<number | null>(null)
  const [resumeFrom, setResumeFrom] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const rebuild = async () => {
    setErr(null)
    setRunning(true)
    let from: number | null = resumeFrom ?? 0
    let total = resumeFrom == null ? 0 : (indexed ?? 0)
    setIndexed(total)
    while (from != null) {
      let r: { indexed: number; next: number | null } | null = null
      for (let attempt = 0; r == null; attempt++) {
        try {
          r = await apiPost(`/api/admin/search-index?from=${from}`)
        } catch (e) {
          if (attempt >= RETRY_WAITS.length) {
            setErr(e instanceof Error ? e.message : String(e))
            setResumeFrom(from)
            setRunning(false)
            return
          }
          await sleep(RETRY_WAITS[attempt]!)
        }
      }
      total += r.indexed
      setIndexed(total)
      from = r.next
      if (from != null) await sleep(500)
    }
    setResumeFrom(null)
    setRunning(false)
  }

  return (
    <section className="mt-8" aria-labelledby="search-index">
      <h2 id="search-index" className="mb-2 text-lg font-semibold">
        Search index
      </h2>
      <p className="text-ink-soft mb-3 text-sm">
        Accepting a preprint indexes it. Rebuild only after the database was loaded from elsewhere.
      </p>
      <button type="button" className="btn btn-secondary" disabled={running} onClick={rebuild}>
        <RefreshCw className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} aria-hidden="true" />
        {running
          ? 'Rebuilding…'
          : resumeFrom != null
            ? 'Resume rebuilding'
            : 'Rebuild search index'}
      </button>
      {indexed != null ? (
        <p className="text-ink-soft mt-2 text-sm" role="status">
          {indexed.toLocaleString()} preprints indexed{running ? ' so far' : '.'}
        </p>
      ) : null}
      {err ? (
        <Notice tone="error" className="mt-2">
          {err}
        </Notice>
      ) : null}
    </section>
  )
}
