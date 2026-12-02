/**
 * Purge withdrawn preprints whose files were removed here, for admins on Staff → Preprints →
 * Files removed (beta feedback #82): delete their files from storage and clear their title,
 * abstract and authors, for all of them or those whose files were removed at least N days ago.
 * The withdrawn page, DOI, dates, public statement and history stay. Asks once more before it
 * runs, since it cannot be undone.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Notice, formatDate } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

export function PurgeRemoved() {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['removed-waiting'],
    queryFn: () => apiGet<{ waiting: number; oldest: string | null }>('/api/moderation/removed'),
  })
  const [scope, setScope] = useState<'all' | 'days'>('days')
  const [days, setDays] = useState(90)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  if (!data) return null
  const waiting = data.waiting

  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiPost<{ preprints: string[]; files: number }>(
        '/api/moderation/removed/purge',
        { olderThanDays: scope === 'all' ? null : days },
      )
      setResult(
        `Purged ${res.preprints.length} preprint${res.preprints.length === 1 ? '' : 's'} (${res.files} file${res.files === 1 ? '' : 's'} deleted).`,
      )
      setConfirming(false)
      await qc.invalidateQueries({ queryKey: ['removed-waiting'] })
      await qc.invalidateQueries({ queryKey: ['staff-preprints'] })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="purge-h" className="card mb-4 p-4 text-sm">
      <h2 id="purge-h" className="text-base">
        Purge removed files
      </h2>
      <p className="text-ink-soft mt-1">
        {waiting
          ? `${waiting} withdrawn preprint${waiting === 1 ? ' still has its' : 's still have their'} removed files and content, oldest removed ${formatDate(data.oldest)}.`
          : 'Every preprint whose files were removed has been purged.'}{' '}
        Purging deletes their files and clears their title, abstract, and authors. The withdrawn
        page, DOI, dates, public reason, and history stay. It cannot be undone.
      </p>
      {result ? (
        <Notice tone="success" className="mt-3">
          {result}
        </Notice>
      ) : null}
      {err ? (
        <Notice tone="error" className="mt-3">
          {err}
        </Notice>
      ) : null}
      {waiting ? (
        <fieldset className="mt-3 flex flex-wrap items-center gap-3">
          <legend className="sr-only">Which preprints</legend>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="purge-scope"
              checked={scope === 'days'}
              onChange={() => setScope('days')}
            />
            Files removed at least
            <input
              type="number"
              min={0}
              max={3650}
              className="input w-20 py-1"
              aria-label="Days since removal"
              value={days}
              onChange={(e) => setDays(Math.max(0, Number(e.target.value) || 0))}
            />
            days ago
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="purge-scope"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
            />
            All of them
          </label>
          {confirming ? (
            <span className="flex items-center gap-2">
              <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={run}>
                {busy ? 'Purging…' : 'Yes, purge for good'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirming(true)}
            >
              Purge…
            </button>
          )}
        </fieldset>
      ) : null}
    </section>
  )
}
