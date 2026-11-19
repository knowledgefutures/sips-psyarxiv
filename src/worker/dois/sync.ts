/**
 * Version DOIs through Doily: what is owed, sending it, and what comes back.
 *
 *   accept        publish.ts adds a `version_dois` row (pending, stale) in the publish batch
 *   send          `syncDois`: mint (first time) or update, then submit; stale → 0
 *   outcome       `applyDeposit`, from Doily's webhook or a submit that settled at once:
 *                 registered → the DOI goes into `preprint_versions.doi`, so pages show it;
 *                 failed → kept off the page, the reason on the row
 *   metadata      `markDoisStale` when a published version's metadata changes; sent again
 *
 * Retrying a registrar's refusal is Doily's job. The sweep (cron, every ten minutes) only resends
 * what never reached Doily, or a change made while the deposit was queued there.
 */
import { isDoilyError } from '@knowledgefutures/sdk/doily'

import type { DoiStatus } from '~/db/schema'

import { catalogPathsFor, purge } from '../cache'
import { markCatalogChanged } from '../catalog/aggregates'
import type { WorkerEnv } from '../env'
import { now } from '../http'
import { registrarFor, type Deposit, type MintTarget, type Registrar } from './doily'
import { depositInput, loadVersionRecord, type PreprintDepositInput } from './input'
import { mintTarget, VERSION_DOIS } from './scheme'

export interface DoiDeps {
  db: D1Database
  appUrl: string
  /** Null when this environment has no Doily: DOIs stay pending. */
  registrar: Registrar | null
  /** A version's DOI became public: clear what caches the preprint. */
  published(preprintId: string): Promise<void>
}

export function doiDeps(env: WorkerEnv): DoiDeps {
  return {
    db: env.DB,
    appUrl: env.APP_URL,
    registrar: registrarFor(env),
    published: async (preprintId) => {
      await purge(env, catalogPathsFor(preprintId))
      await markCatalogChanged(env.DB)
    },
  }
}

interface Row {
  version_id: string
  preprint_id: string
  version: number
  doi: string | null
  deposit_id: string | null
  status: DoiStatus
  stale: number
  deposit_at: string | null
  changed_at: string | null
  mint_key: string | null
  /** JSON: `MintRequest`. */
  mint_request: string | null
}

/** A minting create as first sent, and the metadata change it was read after. */
interface MintRequest {
  input: PreprintDepositInput
  target: MintTarget
  changedAt: string | null
}

/** A sweep that died mid-send gives the row up after this long. */
const CLAIM_MINUTES = 5

/**
 * Doily's codes for a create that is wrong in itself: sending it again unchanged would not
 * help. Anything else waits for the next sweep: Doily down or busy (`unavailable`,
 * `doi_check_unavailable`, `mint_failed`), not set up or approved yet (`no_prefix`,
 * `ambiguous_prefix`, `prefix_not_approved`, …), or a call it doesn't understand yet.
 */
const REFUSED = new Set([
  'invalid_input',
  'unknown_deposit',
  'doi_taken',
  'doi_exists_elsewhere',
  'cannot_mint_under',
  'idempotency_key_reused',
])

/**
 * A refused mint made nothing at Doily, so once the metadata changes or a moderator retries,
 * it is built afresh under a new idempotency key. Old row values throughout (SQLite evaluates
 * SET against the row as it was).
 */
const FRESH_MINT = `
  mint_request = CASE WHEN doi IS NULL AND status = 'failed' THEN NULL ELSE mint_request END,
  mint_key = CASE WHEN doi IS NULL AND status = 'failed' THEN version_id || ':' || ? ELSE mint_key END`

/** The statement that asks for a version's DOI; part of the publish batch. */
export function requestDoi(
  db: D1Database,
  v: { versionId: string; preprintId: string; version: number },
): D1PreparedStatement {
  return db
    .prepare('INSERT INTO version_dois (version_id, preprint_id, version) VALUES (?, ?, ?)')
    .bind(v.versionId, v.preprintId, v.version)
}

/**
 * A published version's metadata changed (title, authors, abstract, licence, journal DOI): send
 * each of the preprint's deposits again. Call it from any edit of a published version.
 */
export async function markDoisStale(db: D1Database, preprintId: string): Promise<number> {
  const r = await db
    .prepare(
      `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?, ${FRESH_MINT}
       WHERE preprint_id = ?`,
    )
    .bind(new Date().toISOString(), now(), Date.now().toString(36), preprintId)
    .run()
  return r.meta.changes ?? 0
}

export type SendResult = 'sent' | 'waiting' | 'failed' | 'busy'

export interface ApplyResult {
  changed: boolean
  resend: string | null
}

/** Send whatever is stale: one preprint's versions, or the oldest few. */
export async function syncDois(
  deps: DoiDeps,
  o: { preprintId?: string; limit?: number } = {},
): Promise<Record<string, SendResult>> {
  if (!deps.registrar) return {}
  const { results } = await deps.db
    .prepare(
      `SELECT * FROM version_dois WHERE stale = 1 ${o.preprintId ? 'AND preprint_id = ?' : ''}
       ORDER BY updated_at LIMIT ?`,
    )
    .bind(...(o.preprintId ? [o.preprintId] : []), o.limit ?? 25)
    .all<Row>()
  const out: Record<string, SendResult> = {}
  // One at a time: earlier versions first, so a later one can name their minted DOIs.
  for (const row of results.sort((a, b) => a.version - b.version)) {
    out[row.version_id] = await send(deps, row)
  }
  return out
}

async function send(deps: DoiDeps, row: Row): Promise<SendResult> {
  const { db } = deps
  const registrar = deps.registrar!
  const stamp = now()
  const claimed = await db
    .prepare(
      `UPDATE version_dois SET claimed_at = ?
       WHERE version_id = ? AND stale = 1
         AND (claimed_at IS NULL OR claimed_at < datetime('now', ?))`,
    )
    .bind(stamp, row.version_id, `-${CLAIM_MINUTES} minutes`)
    .run()
  if (!claimed.meta.changes) return 'busy'

  // Read again under the claim: another sweep may have minted it since the list was read.
  const fresh = (await db
    .prepare('SELECT * FROM version_dois WHERE version_id = ?')
    .bind(row.version_id)
    .first<Row>())!
  let doi = fresh.doi
  let depositId = fresh.deposit_id
  let sentChange = fresh.changed_at
  try {
    let d: Deposit
    if (!doi) {
      // The first request is kept: a retry after a lost answer sends it again, unchanged, with
      // the same key, and Doily answers the DOI it minted then. A change made since goes as an
      // update once the DOI is known (it leaves the row stale).
      let request = fresh.mint_request ? (JSON.parse(fresh.mint_request) as MintRequest) : null
      const key = fresh.mint_key ?? row.version_id
      if (!request) {
        const record = await loadVersionRecord(db, row.version_id)
        if (!record) throw new Error('The version, or the submission it came from, is gone')
        request = {
          input: depositInput(record, deps.appUrl),
          target: mintTarget(VERSION_DOIS, record.workDoi),
          changedAt: fresh.changed_at,
        }
        await db
          .prepare(
            'UPDATE version_dois SET mint_key = ?, mint_request = ?, updated_at = ? WHERE version_id = ?',
          )
          .bind(key, JSON.stringify(request), now(), row.version_id)
          .run()
      }
      sentChange = request.changedAt
      d = await registrar.mint(request.input, { ...request.target, idempotencyKey: key })
      doi = d.doi
      depositId = d.id
      await db
        .prepare(
          'UPDATE version_dois SET doi = ?, deposit_id = ?, updated_at = ? WHERE version_id = ?',
        )
        .bind(doi, depositId, now(), row.version_id)
        .run()
    } else {
      const record = await loadVersionRecord(db, row.version_id)
      if (!record) throw new Error('The version, or the submission it came from, is gone')
      d = await registrar.update(doi, depositInput(record, deps.appUrl))
      depositId = d.id
    }
    // A retried mint can answer a deposit already submitted.
    if (d.status === 'draft') d = await registrar.submit(d.id)
    // Still stale if the metadata changed after what was sent was read.
    await db
      .prepare(
        `UPDATE version_dois SET stale = CASE WHEN changed_at IS ? THEN 0 ELSE 1 END,
           claimed_at = NULL, deposit_id = ?, error = NULL, sent_at = ?, updated_at = ?
         WHERE version_id = ?`,
      )
      .bind(sentChange, d.id, now(), now(), row.version_id)
      .run()
    await logDoiEvent(db, fresh, fresh.doi ? 'doi_update_sent' : 'doi_requested', {
      doi: d.doi,
      depositId: d.id,
      mode: d.mode,
    })
    await applyDeposit(deps, d)
    return 'sent'
  } catch (err) {
    const message = (err as Error).message
    const refused = isDoilyError(err) && REFUSED.has(err.code)
    if (refused) {
      // Wrong in itself: failed until its metadata changes. A registered DOI stays registered.
      await db
        .prepare(
          `UPDATE version_dois SET stale = 0, claimed_at = NULL, error = ?, updated_at = ?,
             status = CASE status WHEN 'registered' THEN 'registered' ELSE 'failed' END
           WHERE version_id = ?`,
        )
        .bind(message, now(), row.version_id)
        .run()
      await logDoiEvent(
        db,
        fresh,
        fresh.status === 'registered' ? 'doi_update_failed' : 'doi_failed',
        {
          doi,
          depositId,
          error: message,
        },
      )
      return 'failed'
    }
    // Doily unreachable or not set up for this yet, or a queued deposit (sent again once it
    // settles): stays stale for the next sweep.
    await db
      .prepare(
        'UPDATE version_dois SET claimed_at = NULL, error = ?, updated_at = ? WHERE version_id = ?',
      )
      .bind(isDoilyError(err, 'deposit_queued') ? null : message, now(), row.version_id)
      .run()
    if (!isDoilyError(err)) console.error('[dois] send failed', row.version_id, err)
    return 'waiting'
  }
}

/**
 * A deposit's state from Doily, by webhook or as a submit answered it. Idempotent: a state no
 * newer than the last one applied changes nothing. `resend` names the preprint whose metadata
 * changed while this deposit was queued: send it again (`syncDois`).
 */
export async function applyDeposit(deps: DoiDeps, d: Deposit): Promise<ApplyResult> {
  const { db } = deps
  const unchanged: ApplyResult = { changed: false, resend: null }
  const row = await db
    .prepare('SELECT * FROM version_dois WHERE deposit_id = ? OR doi = ? LIMIT 1')
    .bind(d.id, d.doi.toLowerCase())
    .first<Row>()
  if (!row) return unchanged
  if (row.deposit_at && Date.parse(d.updatedAt) <= Date.parse(row.deposit_at)) return unchanged

  const stamp = now()
  // `deposit_at IS ?` makes a concurrent apply of the same event lose cleanly.
  const guard = 'WHERE version_id = ? AND deposit_at IS ?'
  if (d.status === 'registered') {
    const [r] = await db.batch([
      db
        .prepare(
          `UPDATE version_dois SET status = 'registered', error = NULL, deposit_at = ?,
             registered_at = coalesce(registered_at, ?), updated_at = ? ${guard}`,
        )
        .bind(d.updatedAt, stamp, stamp, row.version_id, row.deposit_at),
      // The DOI goes public: every page, the API and the exports read this column.
      db
        .prepare(
          `UPDATE preprint_versions SET doi = ?, updated_at = ?
           WHERE id = ? AND doi IS NOT ? AND EXISTS (
             SELECT 1 FROM version_dois WHERE version_id = ? AND deposit_at = ?)`,
        )
        .bind(d.doi, stamp, row.version_id, d.doi, row.version_id, d.updatedAt),
    ])
    if (!r!.meta.changes) return unchanged
    if (row.status !== 'registered') {
      await logDoiEvent(db, row, 'doi_registered', { doi: d.doi, depositId: d.id })
      await deps.published(row.preprint_id)
    } else {
      await logDoiEvent(db, row, 'doi_updated', { doi: d.doi, depositId: d.id })
    }
  } else if (d.status === 'failed') {
    const r = await db
      .prepare(
        `UPDATE version_dois SET error = ?, deposit_at = ?, updated_at = ?,
           status = CASE status WHEN 'registered' THEN 'registered' ELSE 'failed' END ${guard}`,
      )
      .bind(
        d.error ?? 'Refused by the registrar',
        d.updatedAt,
        stamp,
        row.version_id,
        row.deposit_at,
      )
      .run()
    if (!r.meta.changes) return unchanged
    await logDoiEvent(db, row, row.status === 'registered' ? 'doi_update_failed' : 'doi_failed', {
      doi: d.doi,
      depositId: d.id,
      error: d.error,
    })
  } else {
    // Submitted and waiting: only the clock moves.
    const r = await db
      .prepare(`UPDATE version_dois SET deposit_at = ?, updated_at = ? ${guard}`)
      .bind(d.updatedAt, stamp, row.version_id, row.deposit_at)
      .run()
    return { changed: !!r.meta.changes, resend: null }
  }
  // Metadata changed while it was queued: the caller sends it, now that Doily takes changes.
  return { changed: true, resend: row.stale ? row.preprint_id : null }
}

/** Moderators asked for a failed DOI to be tried again (after fixing what was wrong). */
export async function retryDoi(db: D1Database, versionId: string): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?, ${FRESH_MINT},
         status = CASE status WHEN 'failed' THEN 'pending' ELSE status END
       WHERE version_id = ?`,
    )
    .bind(new Date().toISOString(), now(), Date.now().toString(36), versionId)
    .run()
  return !!r.meta.changes
}

async function logDoiEvent(
  db: D1Database,
  row: Pick<Row, 'preprint_id' | 'version' | 'status'>,
  kind: string,
  data: Record<string, unknown>,
): Promise<void> {
  const to: Record<string, DoiStatus | undefined> = {
    doi_registered: 'registered',
    doi_failed: 'failed',
  }
  await db
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, data)
       VALUES (?, 'preprint', ?, NULL, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      row.preprint_id,
      kind,
      to[kind] ? row.status : null,
      to[kind] ?? null,
      JSON.stringify({ version: row.version, ...data }),
    )
    .run()
}

/** After a request: send the preprint's stale deposits without holding up the answer. */
export function sendDoisSoon(
  env: WorkerEnv,
  ctx: { waitUntil(p: Promise<unknown>): void },
  preprintId: string,
): void {
  ctx.waitUntil(
    syncDois(doiDeps(env), { preprintId }).catch((err) =>
      console.error('[dois] sync failed', preprintId, err),
    ),
  )
}

/** The cron's share, every ten minutes: whatever is still owed. */
export async function sweepDois(env: WorkerEnv, at = new Date()): Promise<void> {
  if (at.getUTCMinutes() % 10 !== 5) return
  try {
    await syncDois(doiDeps(env))
  } catch (err) {
    console.error('[dois] sweep failed', err)
  }
}
