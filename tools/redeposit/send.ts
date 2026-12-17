/**
 * Sending the plan's records to Doily, and asking how they came out. Each record goes whole
 * (`POST /v1/deposits/preprints` names the DOI, so Doily updates the deposit it imported), then is
 * submitted. What happened goes in `sent.jsonl`, one line per event, the newest line per DOI
 * winning: the record of the job, from which a later run carries on.
 *
 * A refusal of the record itself is a failure, listed and not sent again unless asked. Doily's
 * daily cap, or Doily not answering, stops the run: nothing is marked, and the next run carries on.
 *
 * The plan is as of its exports, and PsyArXiv keeps sending records through Doily meanwhile (a new
 * version, a journal article named). So each DOI is looked up just before it is sent: one whose
 * deposit changed after the PsyArXiv export, or that has a deposit the plan didn't know of, is not
 * sent but listed (`changed`), for a plan from fresh exports. Sending it would put the plan's older
 * record over PsyArXiv's newer one. A retry of a DOI this tool sent goes again only while Doily
 * shows the deposit as it left it (failed, or unchanged since). A lookup that fails stops the run,
 * marking nothing: a DOI is never sent unchecked.
 */
import { isDoilyError } from '@knowledgefutures/sdk/doily'

import type { Json, PlanItem } from './plan'

/** What the job needs of Doily's project API (the SDK's client has it). */
export interface DoilyApi {
  createDeposit(kind: 'preprints', input: Json): Promise<DepositView>
  submitDeposit(id: string): Promise<DepositView>
  getDeposit(id: string): Promise<DepositView | null>
  findDeposit(doi: string): Promise<DepositView | null>
}

export interface DepositView {
  id: string
  doi: string
  status: 'draft' | 'queued' | 'registered' | 'failed'
  error: string | null
  updatedAt: string
}

export interface SentEntry {
  doi: string
  /** ISO time of this line. */
  at: string
  depositId?: string
  status: 'queued' | 'registered' | 'failed'
  error?: string
  /** Doily's code for a refusal. */
  code?: string
}

/** Codes that stop the run: nothing wrong with the record, try again later. */
const STOP = new Set([
  'daily_cap',
  'unavailable',
  'unauthorized',
  'not_configured',
  'prefix_mismatch',
  'prefix_not_declared',
  'prefix_not_approved',
  'mode_not_approved',
  'no_credential',
  'ambiguous_credential',
  'unauthenticated',
  'internal',
])

/** Failures in a row that stop a run: past this, it's an outage, not the records. */
export const FAILURE_STREAK = 5

/** The newest line per DOI. */
export function latest(entries: SentEntry[]): Map<string, SentEntry> {
  const out = new Map<string, SentEntry>()
  for (const e of entries) out.set(e.doi, e)
  return out
}

/**
 * The plan's records still to send, in plan order: not sent yet, and not failed unless `retry`
 * names them. `only` limits them to those DOIs; `ordinary` to records with nothing to look at
 * (no flags, not a full record or a new DOI), for the first test batch.
 */
export function toSend(
  items: PlanItem[],
  sent: Map<string, SentEntry>,
  o: { only?: Set<string>; retry?: Set<string>; ordinary?: boolean } = {},
): PlanItem[] {
  return items.filter((i) => {
    if (i.outcome !== 'send' || !i.input) return false
    if (o.only && !o.only.has(i.doi)) return false
    if (o.ordinary && (i.flags.length || !i.depositId || i.changes.includes('full_record')))
      return false
    const last = sent.get(i.doi)
    if (!last) return true
    return last.status === 'failed' && !!o.retry?.has(i.doi)
  })
}

export interface SendResult {
  sent: number
  failed: number
  /** Why the run stopped early, if it did. */
  stopped: string | null
  /** DOIs not sent because Doily's deposit changed since the export: plan them again. */
  changed: string[]
}

/**
 * Whether Doily's deposit for `item` (`now`, null when there is none) has moved since the plan's
 * exports, or since this tool last sent it (`last`): if so, the plan's record is out of date.
 */
export function changedSince(
  item: Pick<PlanItem, 'depositId'>,
  now: DepositView | null,
  exportedAt: number,
  last?: SentEntry,
): boolean {
  if (last) {
    if (!now) return !!item.depositId || !!last.depositId
    if (last.depositId && now.id !== last.depositId) return true
    return now.status !== 'failed' && Date.parse(now.updatedAt) > Date.parse(last.at)
  }
  if (!now) return !!item.depositId
  return !item.depositId || now.id !== item.depositId || Date.parse(now.updatedAt) > exportedAt
}

/**
 * Send up to `limit` records, a few at a time, writing each outcome as it comes. Records held as
 * changed don't count towards `limit`.
 */
export async function sendItems(
  api: DoilyApi,
  items: PlanItem[],
  o: {
    limit: number
    concurrency?: number
    record(e: SentEntry): void
    /**
     * No later than the PsyArXiv export the plan read (ms). A deposit changed after it is held.
     */
    exportedAt: number
    /** The newest line per DOI of what this tool sent before. */
    sent: Map<string, SentEntry>
  },
): Promise<SendResult> {
  const queue = items
  const result: SendResult = { sent: 0, failed: 0, stopped: null, changed: [] }
  let next = 0
  let started = 0
  let streak = 0
  const failed = (why: string) => {
    result.failed++
    if (++streak >= FAILURE_STREAK) result.stopped ??= `${streak} failures in a row, last: ${why}`
  }
  const worker = async () => {
    while (!result.stopped && next < queue.length && started < o.limit) {
      const item = queue[next++]!
      let now: DepositView | null
      try {
        now = await api.findDeposit(item.doi)
      } catch (err) {
        result.stopped ??= `looking up ${item.doi} failed: ${(err as Error).message}`
        return
      }
      if (changedSince(item, now, o.exportedAt, o.sent.get(item.doi))) {
        result.changed.push(item.doi)
        continue
      }
      if (result.stopped || started >= o.limit) return
      started++
      try {
        let d = await api.createDeposit('preprints', item.input!)
        if (d.status === 'draft') d = await api.submitDeposit(d.id)
        const entry: SentEntry = {
          doi: item.doi,
          at: new Date().toISOString(),
          depositId: d.id,
          status:
            d.status === 'failed' ? 'failed' : d.status === 'registered' ? 'registered' : 'queued',
          ...(d.error ? { error: d.error } : {}),
        }
        o.record(entry)
        if (entry.status === 'failed') failed(entry.error ?? 'failed')
        else {
          result.sent++
          streak = 0
        }
      } catch (err) {
        const code = isDoilyError(err) ? String(err.code) : null
        const message = (err as Error).message
        // Already waiting for the registrar, from a submit whose answer was lost: it went.
        if (code === 'deposit_queued' && item.depositId) {
          o.record({
            doi: item.doi,
            at: new Date().toISOString(),
            depositId: item.depositId,
            status: 'queued',
          })
          result.sent++
          streak = 0
          continue
        }
        if (!code || STOP.has(code)) {
          result.stopped ??= code ? `${code}: ${message}` : message
          return
        }
        o.record({
          doi: item.doi,
          at: new Date().toISOString(),
          ...(item.depositId ? { depositId: item.depositId } : {}),
          status: 'failed',
          error: message,
          code,
        })
        failed(message)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? 4) }, worker))
  return result
}

/** Ask Doily about every DOI whose newest line says queued; a line for each that moved on. */
export async function checkSent(
  api: DoilyApi,
  sent: Map<string, SentEntry>,
  o: { record(e: SentEntry): void; concurrency?: number },
): Promise<{ asked: number; registered: number; failed: number; queued: number }> {
  const queued = [...sent.values()].filter((e) => e.status === 'queued' && e.depositId)
  const out = { asked: 0, registered: 0, failed: 0, queued: 0 }
  let next = 0
  const worker = async () => {
    while (next < queued.length) {
      const e = queued[next++]!
      const d = await api.getDeposit(e.depositId!)
      out.asked++
      if (!d || d.status === 'queued' || d.status === 'draft') {
        out.queued++
        continue
      }
      const status = d.status === 'registered' ? 'registered' : 'failed'
      out[status]++
      o.record({
        doi: e.doi,
        at: new Date().toISOString(),
        depositId: d.id,
        status,
        ...(d.error ? { error: d.error } : {}),
      })
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? 6) }, worker))
  return out
}
