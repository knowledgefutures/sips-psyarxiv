/**
 * DOIs that need a look, versions' and preprints' base DOIs alike: refused by Crossref or Doily, waiting to be sent again after an
 * error (with the reason, at once), or still pending an hour after they were sent. A banner says
 * when the connection or the setup keeps every DOI from going. The sidebar counts them. "Send
 * again" resends one; the preprint's DOIs panel has the rest.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Badge, ModFrame, RowList, RowMeta } from '~/components/moderation/frame'
import { Empty, ErrorNote, Loading, Notice, timeAgo } from '~/components/ui'
import type { DoiMode } from '~/db/schema'
import { apiGet, apiPost } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'

interface Row {
  preprintId: string
  /** 0 for a base DOI. */
  version: number
  kind: 'version' | 'base'
  doi: string | null
  status: 'pending' | 'registered' | 'failed'
  mode: DoiMode | null
  stale: number
  error: string | null
  errorCode: string | null
  errorAt: string | null
  since: string
  title: string | null
  /** A withdrawn preprint's update marks it so at Crossref. */
  preprintState: 'published' | 'withdrawn' | null
}

interface Health {
  problem: {
    kind: 'setup' | 'connection'
    code: string
    title: string
    detail: string | null
    at: string | null
  } | null
  waiting: number
  testMode: 'test' | 'simulated' | null
}

const TEST_MODE = {
  test: "Doily runs this site in test mode: the DOIs made here go to Crossref's test system and do not resolve.",
  simulated:
    'Doily runs this site in simulated mode: the DOIs made here reach no registrar and do not resolve.',
} as const

type Trouble = 'refused' | 'update_refused' | 'waiting' | 'slow'

function troubleOf(r: Row): Trouble {
  if (r.status === 'failed') return 'refused'
  if (r.errorAt && r.stale) return 'waiting'
  // Registered, but the new metadata was not taken: Crossref keeps the record as it was.
  if (r.errorAt) return r.status === 'registered' ? 'update_refused' : 'refused'
  return 'slow'
}

const TROUBLE: Record<Trouble, { tone: 'danger' | 'warning'; label: string }> = {
  refused: { tone: 'danger', label: 'Refused' },
  update_refused: { tone: 'danger', label: 'Update refused' },
  waiting: { tone: 'warning', label: 'Waiting to be sent' },
  slow: { tone: 'warning', label: 'Still pending' },
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function ProblemBanner({ health }: { health: Health }) {
  const p = health.problem
  if (!p) return null
  return (
    <Notice tone="error" title={p.title} className="mb-4">
      {p.detail ? <p>{p.detail}</p> : null}
      <p className="mt-1">
        {health.waiting
          ? `${plural(health.waiting, 'DOI is', 'DOIs are')} waiting to be sent.`
          : 'No DOI is waiting yet.'}
        {p.kind === 'connection' ? ' They are tried again every ten minutes.' : ''}
        {p.at ? ` Last tried ${timeAgo(p.at)}.` : ''}
      </p>
    </Notice>
  )
}

interface OsfCheck {
  prefix: string
  more: boolean
  unregistered: {
    versionId: string
    preprintId: string
    version: number
    doi: string
    title: string | null
    postedAt: string | null
  }[]
  registered: number
  unknown: string[]
  skipped: string[]
  bad: string[]
}

/**
 * Admins: OSF versions whose DOI was never registered (OSF's deposit failed, or came after COS
 * lost the prefix), found by date posted or pasted, checked with doi.org, and queued to be
 * deposited under OSF's own name.
 */
function OsfUnregistered() {
  const qc = useQueryClient()
  const [since, setSince] = useState('2026-12-02')
  const [dois, setDois] = useState('')
  const [check, setCheck] = useState<OsfCheck | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setErr(null)
    setDone(null)
    try {
      setCheck(
        await apiPost<OsfCheck>('/api/moderation/dois/osf-unregistered/check', {
          since: since || null,
          dois: dois || null,
        }),
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const queue = async () => {
    if (!check?.unregistered.length) return
    setBusy(true)
    setErr(null)
    try {
      const r = await apiPost<{ queued: string[]; notQueued: number }>(
        '/api/moderation/dois/osf-unregistered/queue',
        { versionIds: check.unregistered.map((x) => x.versionId) },
      )
      setDone(
        `${plural(r.queued.length, 'DOI', 'DOIs')} queued` +
          (r.notQueued ? `; ${r.notQueued} not (registered meanwhile, or changed).` : '.'),
      )
      setCheck(null)
      void qc.invalidateQueries({ queryKey: ['mod-dois'] })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card mt-8 px-4 py-4" aria-labelledby="osf-unreg">
      <h2 id="osf-unreg" className="text-ink text-lg font-semibold">
        OSF DOIs never registered
      </h2>
      <p className="text-ink-soft mt-1 text-sm">
        OSF versions whose DOI doi.org does not know. Queued ones are deposited under the same DOI,
        25 every ten minutes, once Doily is set up. Their pages keep showing the DOI, which resolves
        once it is registered.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="osf-since" className="label">
            Posted on or after
          </label>
          <input
            id="osf-since"
            type="date"
            className="input"
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
        </div>
        <div className="min-w-64 flex-1">
          <label htmlFor="osf-dois" className="label">
            And these DOIs or version ids
          </label>
          <textarea
            id="osf-dois"
            className="input min-h-16 font-mono text-sm"
            value={dois}
            onChange={(e) => setDois(e.target.value)}
            placeholder="10.31234/osf.io/pu3f8_v1"
          />
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || (!since && !dois.trim())}
          onClick={() => void run()}
        >
          Check with doi.org
        </button>
      </div>
      {err ? <ErrorNote error={err} /> : null}
      {done ? <p className="text-ink mt-3 text-sm">{done}</p> : null}
      {check ? (
        <div className="mt-4 text-sm">
          <p className="text-ink">
            {plural(check.unregistered.length, 'DOI is', 'DOIs are')} not registered;{' '}
            {check.registered} registered
            {check.unknown.length ? `; doi.org did not answer for ${check.unknown.length}` : ''}.
            {check.more ? ' More versions match: queue these, then check again.' : ''}
          </p>
          {check.skipped.length ? (
            <p className="text-muted mt-1">
              Not OSF versions with that DOI here, already queued or sent, or not published:{' '}
              <span className="font-mono break-all">{check.skipped.join(', ')}</span>
            </p>
          ) : null}
          {check.bad.length ? (
            <p className="text-accent-700 mt-1">
              Not understood: <span className="font-mono break-all">{check.bad.join(', ')}</span>
            </p>
          ) : null}
          {check.unregistered.length ? (
            <>
              <ul className="mt-3 max-h-80 overflow-y-auto">
                {check.unregistered.map((x) => (
                  <li key={x.versionId} className="border-line border-b py-1.5">
                    <span className="font-mono break-all">{x.doi}</span>
                    <span className="text-muted">
                      {' · '}
                      {x.title ?? x.preprintId}
                      {x.postedAt ? ` · posted ${x.postedAt.slice(0, 10)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn-primary mt-3"
                disabled={busy}
                onClick={() => void queue()}
              >
                Queue {plural(check.unregistered.length, 'DOI', 'DOIs')} for deposit
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export default function DoiProblems() {
  const { data: ctx } = useAppContext()
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({
    queryKey: ['mod-dois'],
    queryFn: () => apiGet<{ dois: Row[]; health: Health }>('/api/moderation/dois'),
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
      subtitle="Version and preprint DOIs refused by Crossref or Doily, waiting to be sent again, or still pending an hour after they were sent."
    >
      {data ? <ProblemBanner health={data.health} /> : null}
      {data?.health.testMode ? (
        <p className="text-ink-soft mb-4 text-sm">{TEST_MODE[data.health.testMode]}</p>
      ) : null}
      {err ? <ErrorNote error={err} /> : null}
      {isLoading ? (
        <Loading label="Loading DOIs" rows={3} />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.dois.length ? (
        <Empty title="Nothing needs attention">
          {data?.health.problem
            ? 'No DOI has been refused.'
            : 'Every DOI is registered or on its way.'}
        </Empty>
      ) : (
        <RowList>
          {data.dois.map((r) => {
            const key = `${r.preprintId}/${r.version}`
            const trouble = troubleOf(r)
            return (
              <li key={key} className="card px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={TROUBLE[trouble].tone}>{TROUBLE[trouble].label}</Badge>
                      {r.mode && r.mode !== 'live' ? (
                        <Badge tone="neutral">
                          {r.mode === 'test' ? 'Test mode' : 'Simulated'}
                        </Badge>
                      ) : null}
                      {r.preprintState === 'withdrawn' ? (
                        <Badge tone="neutral">Withdrawn</Badge>
                      ) : null}
                    </span>
                    <Link
                      to={`/staff/preprints/${r.preprintId}#pp-dois`}
                      className="text-ink hover:text-brand-700 mt-1 block font-serif text-lg"
                    >
                      {r.title ?? r.preprintId}
                    </Link>
                    <div className="text-muted mt-0.5 text-xs">
                      {r.preprintId} {r.kind === 'base' ? 'all versions' : `v${r.version}`}
                      {r.doi ? (
                        <>
                          {' · '}
                          <span className="font-mono break-all">{doiUrl(r.doi)}</span>
                        </>
                      ) : null}
                    </div>
                    {r.error || r.errorCode ? (
                      <p className="text-accent-700 mt-1 text-sm">
                        {r.error ?? `Doily answered ${r.errorCode}`}
                      </p>
                    ) : null}
                    {trouble === 'update_refused' ? (
                      <p className="text-muted mt-1 text-xs">
                        The DOI stays registered, with the metadata sent before.
                      </p>
                    ) : null}
                  </div>
                  <RowMeta>
                    <div>
                      {trouble === 'slow'
                        ? `Waiting since ${timeAgo(r.since)}`
                        : r.errorAt
                          ? `Last tried ${timeAgo(r.errorAt)}`
                          : `Last sent ${timeAgo(r.since)}`}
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
      {ctx?.capabilities.isAdmin ? <OsfUnregistered /> : null}
    </ModFrame>
  )
}
