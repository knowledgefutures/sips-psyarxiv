/**
 * Each version's DOI from Doily, for moderators: registered, being registered, or refused with
 * Crossref's reason and a way to send it again once fixed. Imported versions keep OSF's DOIs and
 * are not listed.
 */
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Badge, Panel } from '~/components/moderation/frame'
import { ErrorNote, formatDate } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

interface DoiRow {
  version: number
  doi: string | null
  status: 'pending' | 'registered' | 'failed'
  stale: number
  error: string | null
  sentAt: string | null
  registeredAt: string | null
}

const STATUS = {
  pending: { tone: 'info', label: 'Being registered' },
  registered: { tone: 'success', label: 'Registered' },
  failed: { tone: 'danger', label: 'Refused' },
} as const

export function DoiPanel({ preprintId }: { preprintId: string }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['mod-preprint-dois', preprintId],
    queryFn: () => apiGet<{ dois: DoiRow[] }>(`/api/moderation/preprints/${preprintId}/dois`),
  })
  const [busy, setBusy] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!data?.dois.length && !error) return null

  const retry = async (version: number) => {
    setBusy(version)
    setErr(null)
    try {
      await apiPost(`/api/moderation/preprints/${preprintId}/dois/${version}/retry`)
      void refetch()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel id="pp-dois" title="DOIs">
      {error ? <ErrorNote error={error} /> : null}
      <ul className="divide-line divide-y text-sm">
        {data?.dois.map((d) => (
          <li key={d.version} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>v{d.version}</strong> ·{' '}
                <span className="font-mono text-xs">{d.doi ?? 'not minted yet'}</span>{' '}
                <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                {d.stale && d.status !== 'failed' ? (
                  <span className="text-muted ml-2 text-xs">changes not yet sent</span>
                ) : null}
              </span>
              {d.status === 'failed' ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy === d.version}
                  onClick={() => void retry(d.version)}
                >
                  Send again
                </button>
              ) : null}
            </div>
            {d.registeredAt ? (
              <div className="text-muted text-xs">Registered {formatDate(d.registeredAt)}</div>
            ) : null}
            {d.error ? <div className="text-accent-700 mt-1 text-xs">{d.error}</div> : null}
          </li>
        ))}
      </ul>
      {err ? <ErrorNote error={err} /> : null}
    </Panel>
  )
}
