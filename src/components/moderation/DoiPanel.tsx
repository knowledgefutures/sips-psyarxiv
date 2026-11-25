/**
 * Each version's DOI from Doily, for moderators: registered, being registered, or refused with
 * Crossref's reason and a way to send it again once fixed; a registered DOI whose update was
 * refused says so too, since Crossref then keeps the old record. A DOI registered in test or
 * simulated mode is labeled as one; admins can register such a version again for a live DOI.
 * The preprint's base DOI, for all versions, is listed first, and goes the same way. Imported
 * versions keep OSF's DOIs and are not listed, until a base gives one its own `_v<n>`; one
 * imported without a record of its own gets none, which the panel says. Updates itself while a
 * DOI is on its way.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { Badge, Panel } from '~/components/moderation/frame'
import { ErrorNote, formatDate } from '~/components/ui'
import type { DoiMode } from '~/db/schema'
import { apiGet, apiPost } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'
import { useDoiStatus } from '~/lib/dois'

interface DoiRow {
  /** 0 for the base. */
  version: number
  kind: 'version' | 'base'
  doi: string | null
  status: 'pending' | 'registered' | 'failed'
  mode: DoiMode | null
  stale: number
  error: string | null
  errorCode: string | null
  errorAt: string | null
  sentAt: string | null
  registeredAt: string | null
  checkedAt: string | null
}

const STATUS = {
  pending: { tone: 'info', label: 'Being registered' },
  registered: { tone: 'success', label: 'Registered' },
  failed: { tone: 'danger', label: 'Refused' },
} as const

const MODE: Record<DoiMode, string> = {
  live: 'Live',
  test: 'Test mode',
  simulated: 'Simulated',
}

/** "All versions" for the base DOI, `v<n>` for a version's. */
const label = (d: Pick<DoiRow, 'kind' | 'version'>) =>
  d.kind === 'base' ? 'All versions' : `v${d.version}`

/** A live DOI, registered or on its way, stays; anything else can be deposited again. */
const canRegisterAgain = (d: DoiRow) => !(d.mode === 'live' && d.doi && d.status !== 'failed')

/** Registered, and the last update was not taken: nothing will send it again by itself. */
const updateRefused = (d: DoiRow) => d.status === 'registered' && !!d.errorAt && !d.stale

export function DoiPanel({ preprintId }: { preprintId: string }) {
  const { data: ctx } = useAppContext()
  const isAdmin = !!ctx?.capabilities.isAdmin
  const { data, error, refetch } = useQuery({
    queryKey: ['mod-preprint-dois', preprintId],
    queryFn: () =>
      apiGet<{ dois: DoiRow[]; withoutRecord?: number[] }>(
        `/api/moderation/preprints/${preprintId}/dois`,
      ),
  })
  // The public status polls (and nudges Doily) while a DOI is on its way; follow its changes.
  const live = useDoiStatus(preprintId, !!data?.dois.length)
  const signature = JSON.stringify(live.data ?? null)
  useEffect(() => {
    if (signature !== 'null') void refetch()
  }, [signature, refetch])

  const [busy, setBusy] = useState<number | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!data?.dois.length && !error) return null

  const act = async (version: number, action: 'retry' | 'register-again') => {
    setBusy(version)
    setErr(null)
    try {
      await apiPost(`/api/moderation/preprints/${preprintId}/dois/${version}/${action}`)
      setConfirming(null)
      await refetch()
      void live.refetch()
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
        {data?.dois.map((d) => {
          const registered = d.status === 'registered' && !!d.doi
          const real = registered && d.mode === 'live'
          return (
            <li key={d.version} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{label(d)}</strong> ·{' '}
                  {real ? (
                    <a
                      href={doiUrl(d.doi!)}
                      target="_blank"
                      rel="noreferrer"
                      className="link font-mono text-xs"
                    >
                      {doiUrl(d.doi!)}
                    </a>
                  ) : (
                    <span className="font-mono text-xs break-all">
                      {d.doi ? doiUrl(d.doi) : 'not sent yet'}
                    </span>
                  )}{' '}
                  <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>{' '}
                  {updateRefused(d) ? (
                    <>
                      <Badge tone="danger">Update refused</Badge>{' '}
                    </>
                  ) : null}
                  {registered && !real ? (
                    <Badge tone="neutral">Test DOI, does not resolve</Badge>
                  ) : d.mode && d.mode !== 'live' ? (
                    <Badge tone="neutral">{MODE[d.mode]}</Badge>
                  ) : null}
                  {d.stale && d.status !== 'failed' ? (
                    <span className="text-muted ml-2 text-xs">changes not yet sent</span>
                  ) : null}
                </span>
                <span className="flex flex-wrap gap-2">
                  {d.status === 'failed' || updateRefused(d) ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy === d.version}
                      onClick={() => void act(d.version, 'retry')}
                    >
                      Send again
                    </button>
                  ) : null}
                  {isAdmin && canRegisterAgain(d) && confirming !== d.version ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy === d.version}
                      onClick={() => setConfirming(d.version)}
                    >
                      Register again
                    </button>
                  ) : null}
                </span>
              </div>
              {confirming === d.version ? (
                <div className="bg-brand-50 mt-2 rounded px-3 py-2 text-xs">
                  <p className="text-ink">
                    Register {d.kind === 'base' ? 'the DOI for all versions' : `v${d.version}`}{' '}
                    again in the mode Doily runs in now?
                    {d.doi ? ` ${doiUrl(d.doi)} will no longer be shown.` : ''}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy === d.version}
                      onClick={() => void act(d.version, 'register-again')}
                    >
                      Register again
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirming(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
              {d.registeredAt ? (
                <div className="text-muted text-xs">Registered {formatDate(d.registeredAt)}</div>
              ) : d.status === 'pending' && d.sentAt ? (
                <div className="text-muted text-xs">
                  Sent {formatDate(d.sentAt, true)}
                  {d.checkedAt ? `, last checked ${formatDate(d.checkedAt, true)}` : ''}
                </div>
              ) : null}
              {d.error ? <div className="text-accent-700 mt-1 text-xs">{d.error}</div> : null}
            </li>
          )
        })}
      </ul>
      {data?.withoutRecord?.length ? (
        <p className="text-muted border-line mt-2 border-t pt-2 text-xs">
          {data.withoutRecord.map((v) => `v${v}`).join(', ')}: no DOI of{' '}
          {data.withoutRecord.length > 1 ? 'their' : 'its'} own yet. Imported from OSF without{' '}
          {data.withoutRecord.length > 1 ? 'records' : 'a record'} of{' '}
          {data.withoutRecord.length > 1 ? 'their' : 'its'} own, so a new DOI would carry the latest
          version&rsquo;s authors and license. Once the OSF import is run again, the next new
          version or journal-article change gives {data.withoutRecord.length > 1 ? 'them' : 'it'}{' '}
          one.
        </p>
      ) : null}
      {err ? <ErrorNote error={err} /> : null}
    </Panel>
  )
}
