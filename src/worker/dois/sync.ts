/**
 * DOIs through Doily: what is owed, sending it, and what comes back. A version's DOI and a
 * preprint's base DOI (scheme.ts) are both `version_dois` rows and go the same way.
 *
 *   accept        publish.ts adds a `version_dois` row (pending, stale) in the publish batch,
 *                 and asks for the base (`requestBaseDoi`): a new row, or the base sent
 *                 again, plus a row for any version without its `_v<n>` DOI
 *   send          `syncDois`: create (first time, naming the DOI scheme.ts forms) or update,
 *                 then submit; stale → 0. Versions go first, the base last, so it can list
 *                 the versions just made
 *   outcome       `applyDeposit`, from Doily's webhook, a submit that settled at once, or
 *                 `checkDeposit` asking Doily (the cron's poll, or a reader's status check):
 *                 registered → the row says so, and a `live` DOI goes into
 *                 `preprint_versions.doi` (a base's into `preprints.base_doi`), so pages, the
 *                 API and the exports show it, while a test or simulated one stays on the row;
 *                 failed → kept off the page, the reason on the row
 *   metadata      `markDoisStale` when a published version's metadata changes, or the preprint is
 *                 withdrawn or removed (input.ts says what then goes); sent again
 *
 * Retrying a registrar's refusal is Doily's job. The sweep (cron, every ten minutes) only resends
 * what never reached Doily, or a change made while the deposit was queued there. The poll (cron,
 * every minute) asks Doily about queued deposits, so nothing depends on the webhook arriving.
 */
import { isDoilyError } from '@knowledgefutures/sdk/doily'

import type { DepositStatus, DoiKind, DoiMode, DoiStatus } from '~/db/schema'

import { catalogPathsFor, purge } from '../cache'
import { markCatalogChanged } from '../catalog/aggregates'
import { HAS_OWN_RECORD } from '../catalog/own-record'
import type { WorkerEnv } from '../env'
import { now } from '../http'
import { registrarFor, type Deposit, type Registrar } from './doily'
import {
  appUrlProblem,
  isLocalAppUrl,
  OWN_ERROR,
  REFUSED,
  sendable,
  setupProblem,
  type DoiProblem,
} from './health'
import {
  depositInput,
  loadBaseRecord,
  loadVersionRecord,
  type PreprintDepositInput,
  type VersionRecord,
} from './input'
import { baseDoi, cameFromOsf, doiSettings, versionDoi, type DoiSettings } from './scheme'

export interface DoiDeps {
  db: D1Database
  appUrl: string
  /** `DOI_PREFIX`, which every DOI a first create names is under; null when wrong. */
  settings: DoiSettings | null
  /** Null when this environment has no Doily, or a setting is wrong: DOIs stay pending. */
  registrar: Registrar | null
  /** Why nothing can be sent from here, when this environment's setup is wrong (health.ts). */
  setup?: DoiProblem | null
  /** A version's pending DOI settled: clear what caches the preprint. */
  published(preprintId: string): Promise<void>
}

/**
 * Never throws. A wrong `DOI_PREFIX`, or no Doily, leaves `registrar` null and
 * says why in `setup`: nothing is sent until it is fixed, while Doily's events and the status
 * endpoint still work from the rows.
 */
export function doiDeps(env: WorkerEnv): DoiDeps {
  let settings: DoiSettings | null = null
  let setup: DoiProblem | null = null
  try {
    settings = doiSettings(env)
  } catch (err) {
    setup = setupProblem('bad_setting', 'A DOI setting is wrong', (err as Error).message)
  }
  const url = env.KF_DOILY_URL?.trim()
  if (!setup && !url) {
    setup = setupProblem(
      'not_set_up',
      'DOI registration is not set up',
      'KF_DOILY_URL is not set in this environment, so no DOI is sent.',
    )
  }
  // The stand-in reaches nothing: only for a copy running on this machine.
  if (!setup && url?.startsWith('memory:') && !isLocalAppUrl(env.APP_URL)) {
    setup = setupProblem(
      'not_set_up',
      'DOI registration is not set up',
      'KF_DOILY_URL is the local stand-in (memory://), which is only for local development, so no DOI is sent.',
    )
  }
  let registrar: Registrar | null = null
  if (!setup && settings) {
    try {
      registrar = registrarFor(env, settings.prefix)
    } catch (err) {
      setup = setupProblem('bad_setting', 'KF_DOILY_URL is wrong', (err as Error).message)
    }
  }
  return {
    db: env.DB,
    appUrl: env.APP_URL,
    settings,
    registrar,
    setup,
    published: async (preprintId) => {
      await purge(env, catalogPathsFor(preprintId))
      await markCatalogChanged(env.DB)
    },
  }
}

export interface Row {
  /** A version's id, or `base:<preprint id>` (`baseRowId`). */
  version_id: string
  preprint_id: string
  /** 0 for a base. */
  version: number
  kind: DoiKind
  doi: string | null
  deposit_id: string | null
  status: DoiStatus
  stale: number
  deposit_at: string | null
  changed_at: string | null
  mint_key: string | null
  /** JSON: `FirstCreate`. */
  mint_request: string | null
  mode: DoiMode | null
  deposit_status: DepositStatus | null
  checked_at: string | null
  sent_at: string | null
  registered_at: string | null
  error: string | null
  error_code: string | null
  error_at: string | null
  /** JSON: the DOIs the last record sent named: a version's `isVersionOf`, a base's `hasVersion`. */
  version_of: string | null
}

/** A version's first create as sent, and the metadata change it was read after. */
interface FirstCreate {
  input: PreprintDepositInput
  /** The DOI it names. A request kept from before every DOI was named has `prefix` instead. */
  target: { doi: string } | { prefix: string }
  changedAt: string | null
}

/** A sweep that died mid-send gives the row up after this long. */
export const CLAIM_MINUTES = 5

/** Doily is asked about one deposit at most this often, however many readers are watching. */
export const CHECK_SECONDS = 15

/** The cron's poll leaves a deposit this long after sending before it asks. */
const POLL_AFTER_SECONDS = 45

/** Deposits the cron asks Doily about per minute. */
const POLL_BATCH = 5

/** A row's error: set with its code and the time, cleared together. */
const NO_ERROR = 'error = NULL, error_code = NULL, error_at = NULL'

/**
 * A refused first create made nothing at Doily, so once the metadata changes or a moderator
 * retries, it is built afresh under a new idempotency key. Old row values throughout (SQLite
 * evaluates SET against the row as it was).
 */
const FRESH_MINT = `
  mint_request = CASE WHEN doi IS NULL AND status = 'failed' THEN NULL ELSE mint_request END,
  mint_key = CASE WHEN doi IS NULL AND status = 'failed' THEN version_id || ':' || ? ELSE mint_key END`

/** The row a preprint's base DOI is kept on. */
export const baseRowId = (preprintId: string) => `base:${preprintId}`

/**
 * The statements that ask for the preprint's base DOI: a new base row, or the base sent again (a
 * new version, an edit), and a row for each version (none once purged) that has neither one nor its
 * `<base>_v<n>` DOI, so an imported version 1 whose plain DOI becomes the base gets its own
 * `_v1`, once it has a record of its own (`HAS_OWN_RECORD`); until then it is left as it is.
 * Run after the new version's row, in the same batch. None while `DOI_PREFIX` is wrong (nothing
 * is sent then anyway).
 */
export function requestBaseDoi(
  db: D1Database,
  env: Pick<WorkerEnv, 'DOI_PREFIX'>,
  p: { preprintId: string; fromOsf: boolean },
): D1PreparedStatement[] {
  let settings: DoiSettings
  try {
    settings = doiSettings(env)
  } catch {
    return []
  }
  const id = baseRowId(p.preprintId)
  const name = baseDoi(settings.prefix, p)
  return [
    // An OSF-era preprint whose plain DOI is version 1's (imported as Crossref has it,
    // tools/single-flow): that DOI becomes the base, its row moving over with its deposit, and
    // version 1 gets its own `_v1` below, as designed for preprints posted before versioning.
    db
      .prepare(
        `UPDATE version_dois SET version_id = ?1, kind = 'base', version = 0
         WHERE preprint_id = ?2 AND kind = 'version' AND lower(doi) = lower(?3)
           AND NOT EXISTS (SELECT 1 FROM version_dois b WHERE b.version_id = ?1)`,
      )
      .bind(id, p.preprintId, name),
    db
      .prepare(
        `INSERT OR IGNORE INTO version_dois (version_id, preprint_id, version, kind)
         VALUES (?, ?, 0, 'base')`,
      )
      .bind(id, p.preprintId),
    db
      .prepare(
        `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?, ${FRESH_MINT}
         WHERE version_id = ?`,
      )
      .bind(new Date().toISOString(), now(), Date.now().toString(36), id),
    db
      .prepare(
        `INSERT OR IGNORE INTO version_dois (version_id, preprint_id, version)
         SELECT pv.id, pv.preprint_id, pv.version FROM preprint_versions pv
         WHERE pv.preprint_id = ? AND NOT EXISTS (SELECT 1 FROM preprints rp WHERE rp.id = pv.preprint_id AND rp.purged_at IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM version_dois d WHERE d.version_id = pv.id)
           AND (pv.doi IS NULL OR lower(pv.doi) != lower(? || '_v' || pv.version))
           AND ${HAS_OWN_RECORD()}`,
      )
      .bind(p.preprintId, name),
  ]
}

/**
 * The versions of a preprint with a base that would have their own `_v<n>` DOI by now, but have
 * no record of their own to send (`HAS_OWN_RECORD`), so are left as they are: for staff, who
 * otherwise see no row for them.
 */
export async function versionsWithoutRecord(
  db: D1Database,
  env: Pick<WorkerEnv, 'DOI_PREFIX'>,
  preprintId: string,
): Promise<number[]> {
  let settings: DoiSettings
  try {
    settings = doiSettings(env)
  } catch {
    return []
  }
  const name = baseDoi(settings.prefix, {
    preprintId,
    fromOsf: await cameFromOsf(db, preprintId),
  })
  const { results } = await db
    .prepare(
      `SELECT pv.version FROM preprint_versions pv
       WHERE pv.preprint_id = ? AND NOT EXISTS (SELECT 1 FROM preprints rp WHERE rp.id = pv.preprint_id AND rp.purged_at IS NOT NULL)
         AND EXISTS (SELECT 1 FROM version_dois b WHERE b.version_id = ?)
         AND NOT EXISTS (SELECT 1 FROM version_dois d WHERE d.version_id = pv.id)
         AND (pv.doi IS NULL OR lower(pv.doi) != lower(? || '_v' || pv.version))
         AND NOT (${HAS_OWN_RECORD()})
       ORDER BY pv.version`,
    )
    .bind(preprintId, baseRowId(preprintId), name)
    .all<{ version: number }>()
  return results.map((r) => r.version)
}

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
 * A published version's metadata changed (title, authors, abstract, license, journal DOI): send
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

/**
 * `markDoisStale` for several preprints as one statement, for a caller's batch: the change and
 * the resend then commit together, so a failure can't leave a change that is never sent.
 */
export function markDoisStaleStatement(db: D1Database, preprintIds: string[]): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?, ${FRESH_MINT}
       WHERE preprint_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(new Date().toISOString(), now(), Date.now().toString(36), JSON.stringify(preprintIds))
}

/** `skipped`: a version with no record of its own, whose row was dropped (`HAS_OWN_RECORD`). */
export type SendResult = 'sent' | 'waiting' | 'failed' | 'busy' | 'skipped'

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
         AND ${sendable()}
       ORDER BY updated_at LIMIT ?`,
    )
    .bind(...(o.preprintId ? [o.preprintId] : []), o.limit ?? 25)
    .all<Row>()
  const out: Record<string, SendResult> = {}
  // One at a time: earlier versions first, so a later one can name their DOIs, and the
  // base last, so it can list them all.
  const order = (r: Row) => (r.kind === 'base' ? Infinity : r.version)
  for (const row of results.sort((a, b) => order(a) - order(b))) {
    out[row.version_id] = await send(deps, row)
  }
  return out
}

async function send(deps: DoiDeps, row: Row): Promise<SendResult> {
  const { db } = deps
  const registrar = deps.registrar!
  const stamp = now()
  // Sendable checked again here: a preprint removed since the list was read sends no first create.
  const claimed = await db
    .prepare(
      `UPDATE version_dois SET claimed_at = ?
       WHERE version_id = ? AND stale = 1 AND ${sendable()}
         AND (claimed_at IS NULL OR claimed_at < datetime('now', ?))`,
    )
    .bind(stamp, row.version_id, `-${CLAIM_MINUTES} minutes`)
    .run()
  if (!claimed.meta.changes) return 'busy'

  // Read again under the claim: another sweep may have created it since the list was read.
  const fresh = (await db
    .prepare('SELECT * FROM version_dois WHERE version_id = ?')
    .bind(row.version_id)
    .first<Row>())!
  // A version with no record of its own (an OSF import from before each version had one) never
  // gets a DOI made for it: the row, never sent, goes, and the version is left as it is.
  if (fresh.kind === 'version' && !fresh.doi && !fresh.mint_request) {
    const dropped = await db
      .prepare(
        `DELETE FROM version_dois WHERE version_id = ? AND doi IS NULL AND mint_request IS NULL
           AND EXISTS (SELECT 1 FROM preprint_versions pv
                       WHERE pv.id = version_dois.version_id AND NOT (${HAS_OWN_RECORD()}))`,
      )
      .bind(row.version_id)
      .run()
    if (dropped.meta.changes) return 'skipped'
  }
  let doi = fresh.doi
  let depositId = fresh.deposit_id
  let sentChange = fresh.changed_at
  // Asked afresh before a first create, so a project that has just gone live names no test DOIs.
  const mode = await registrar.mode({ fresh: !doi })
  if (doi && fresh.mode && fresh.mode !== mode) {
    // Doily updates by DOI in the mode it runs in now, so this would make a new deposit of the
    // DOI there. Only "Register again" moves a version to another mode.
    if (mode === null) {
      return release(db, row.version_id, {
        code: 'mode_unknown',
        message: "Doily's mode could not be confirmed, so the update waits.",
      })
    }
    await db
      .prepare(
        `UPDATE version_dois SET stale = 0, claimed_at = NULL, error = ?,
           error_code = 'mode_changed', error_at = ?, updated_at = ?
         WHERE version_id = ?`,
      )
      .bind(
        `Deposited in ${fresh.mode} mode; Doily now runs in ${mode}. Register again for a ${mode} DOI.`,
        now(),
        now(),
        row.version_id,
      )
      .run()
    return 'failed'
  }
  // Each DOI resolves to a page under APP_URL: a live one must be public.
  const url = appUrlProblem(deps.appUrl, mode)
  if (url) return release(db, row.version_id, { code: 'app_url', message: url })
  // The DOI a first create names, for the record of a refusal.
  let named: string | null = null
  try {
    let d: Deposit
    let sent: PreprintDepositInput
    if (!doi) {
      // The first request is kept: a retry after a lost answer sends it again, unchanged, with
      // the same key, and Doily answers the deposit it made then. A change made since goes as an
      // update once the DOI is known (it leaves the row stale).
      let request = fresh.mint_request ? (JSON.parse(fresh.mint_request) as FirstCreate) : null
      let key = fresh.mint_key ?? row.version_id
      // One kept from when Doily minted DOIs is made afresh, named, under a key of its own.
      if (request && !('doi' in request.target)) {
        request = null
        key = `${row.version_id}:named`
      }
      if (!request) {
        const { settings } = deps
        if (!settings) throw new Error('DOI_PREFIX is wrong')
        const name = {
          preprintId: row.preprint_id,
          fromOsf: await cameFromOsf(db, row.preprint_id),
        }
        const target =
          fresh.kind === 'base'
            ? baseDoi(settings.prefix, name)
            : versionDoi(settings.prefix, { ...name, version: row.version })
        request = {
          input: depositInput(await loadRecord(db, fresh, mode, target), deps.appUrl),
          target: { doi: target },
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
      const target = request.target as { doi: string }
      named = target.doi
      sent = request.input
      d = await registrar.create(request.input, { doi: target.doi, idempotencyKey: key })
      doi = d.doi
      depositId = d.id
      await db
        .prepare(
          `UPDATE version_dois SET doi = ?, deposit_id = ?, mode = ?, deposit_status = ?,
             updated_at = ? WHERE version_id = ?`,
        )
        .bind(doi, depositId, d.mode, d.status, now(), row.version_id)
        .run()
    } else {
      sent = depositInput(await loadRecord(db, fresh, mode, doi), deps.appUrl)
      d = await registrar.update(doi, sent)
      depositId = d.id
    }
    // A retried create can answer a deposit already submitted.
    if (d.status === 'draft') d = await registrar.submit(d.id)
    // Still stale if the metadata changed after what was sent was read.
    await db
      .prepare(
        `UPDATE version_dois SET stale = CASE WHEN changed_at IS ? THEN 0 ELSE 1 END,
           claimed_at = NULL, deposit_id = ?, mode = ?, deposit_status = ?, ${NO_ERROR},
           version_of = ?, sent_at = ?, updated_at = ?
         WHERE version_id = ?`,
      )
      .bind(
        sentChange,
        d.id,
        d.mode,
        d.status,
        JSON.stringify(relatedOf(sent)),
        now(),
        now(),
        row.version_id,
      )
      .run()
    await logDoiEvent(db, fresh, fresh.doi ? 'doi_update_sent' : 'doi_requested', {
      doi: d.doi,
      depositId: d.id,
      mode: d.mode,
      // Marked withdrawn at Crossref.
      ...(sent.status ? { status: sent.status.type } : {}),
    })
    // Simulated mode answers registered at once.
    await applyDeposit(deps, d)
    return 'sent'
  } catch (err) {
    const message = (err as Error).message
    const code = isDoilyError(err) ? err.code : OWN_ERROR
    if (REFUSED.has(code)) {
      // Wrong in itself, or a name Crossref has from elsewhere: failed; registered stays registered.
      await db
        .prepare(
          `UPDATE version_dois SET stale = 0, claimed_at = NULL, error = ?, error_code = ?,
             error_at = ?, updated_at = ?,
             status = CASE status WHEN 'registered' THEN 'registered' ELSE 'failed' END
           WHERE version_id = ?`,
        )
        .bind(message, code, now(), now(), row.version_id)
        .run()
      await logDoiEvent(
        db,
        fresh,
        fresh.status === 'registered' ? 'doi_update_failed' : 'doi_failed',
        {
          doi: doi ?? named,
          depositId,
          error: message,
        },
      )
      return 'failed'
    }
    // Doily unreachable or not set up for this yet, or a queued deposit (sent again once it
    // settles): stays stale for the next sweep, with the reason.
    if (!isDoilyError(err)) console.error('[dois] send failed', row.version_id, err)
    return release(db, row.version_id, code === 'deposit_queued' ? null : { code, message })
  }
}

/** A version's or a base's record, as it is to be sent now, as the DOI `doi`. */
async function loadRecord(
  db: D1Database,
  row: Pick<Row, 'kind' | 'version_id' | 'preprint_id'>,
  mode: DoiMode | null,
  doi: string,
): Promise<VersionRecord> {
  const record =
    row.kind === 'base'
      ? await loadBaseRecord(db, row.preprint_id, mode, doi)
      : await loadVersionRecord(db, row.version_id, mode)
  if (!record) throw new Error('The version is gone')
  return record
}

/** The preprint's other DOIs a record names: a version's base and previous, a base's versions. */
function relatedOf(input: PreprintDepositInput): string[] {
  return (input.relations ?? [])
    .filter((r) => r.relationshipType === 'isVersionOf' || r.relationshipType === 'hasVersion')
    .map((r) => r.identifier.toLowerCase())
}

/**
 * A DOI registered: the records that should name it and were sent without it, in the same mode,
 * are sent again so they link to it. A version's is named by the next version and by the base;
 * a base's by every version. Returns how many.
 */
async function linkRelated(
  db: D1Database,
  row: Pick<Row, 'preprint_id' | 'version' | 'kind'>,
  d: Pick<Deposit, 'doi' | 'mode'>,
): Promise<number> {
  const base = row.kind === 'base'
  const which = base ? `kind = 'version'` : `(kind = 'base' OR (kind = 'version' AND version = ?))`
  const r = await db
    .prepare(
      `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?
       WHERE preprint_id = ? AND ${which} AND status != 'failed' AND (mode IS NULL OR mode = ?)
         AND (doi IS NOT NULL OR mint_request IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM json_each(coalesce(version_of, '[]'))
                         WHERE lower(value) = lower(?))`,
    )
    .bind(
      new Date().toISOString(),
      now(),
      row.preprint_id,
      ...(base ? [] : [row.version + 1]),
      d.mode,
      d.doi,
    )
    .run()
  return r.meta.changes ?? 0
}

/** Leave a claimed row stale for the next sweep, with why it did not go (null: no error). */
async function release(
  db: D1Database,
  versionId: string,
  error: { code: string; message: string } | null,
) {
  const stamp = now()
  await db
    .prepare(
      `UPDATE version_dois SET claimed_at = NULL, error = ?, error_code = ?, error_at = ?,
         updated_at = ? WHERE version_id = ?`,
    )
    .bind(error?.message ?? null, error?.code ?? null, error ? stamp : null, stamp, versionId)
    .run()
  return 'waiting' as const
}

/**
 * A deposit's state from Doily: by webhook, as a submit answered it, or asked for. Idempotent:
 * a state no newer than the last one applied changes nothing. `resend` names the preprint whose
 * metadata changed while this deposit was queued: send it again (`syncDois`).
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
    const stmts = [
      db
        .prepare(
          `UPDATE version_dois SET status = 'registered', ${NO_ERROR}, deposit_at = ?, mode = ?,
             deposit_status = ?, registered_at = coalesce(registered_at, ?), updated_at = ?
           ${guard}`,
        )
        .bind(d.updatedAt, d.mode, d.status, stamp, stamp, row.version_id, row.deposit_at),
    ]
    // Only a live DOI is real: it goes public, where every page, the API and the exports read it.
    if (d.mode === 'live') {
      // A base's goes on the preprint.
      const [table, column, id] =
        row.kind === 'base'
          ? ['preprints', 'base_doi', row.preprint_id]
          : ['preprint_versions', 'doi', row.version_id]
      stmts.push(
        db
          .prepare(
            `UPDATE ${table} SET ${column} = ?, updated_at = ?
             WHERE id = ? AND ${column} IS NOT ? AND EXISTS (
               SELECT 1 FROM version_dois WHERE version_id = ? AND deposit_at = ?)`,
          )
          .bind(d.doi, stamp, id, d.doi, row.version_id, d.updatedAt),
      )
    }
    const [r] = await db.batch(stmts)
    if (!r!.meta.changes) return unchanged
    if (row.status !== 'registered') {
      await logDoiEvent(db, row, 'doi_registered', { doi: d.doi, depositId: d.id, mode: d.mode })
      await deps.published(row.preprint_id)
      // Records sent before this DOI was theirs to name: send them again with it.
      if (await linkRelated(db, row, d)) return { changed: true, resend: row.preprint_id }
    } else {
      await logDoiEvent(db, row, 'doi_updated', { doi: d.doi, depositId: d.id })
    }
  } else if (d.status === 'failed') {
    const r = await db
      .prepare(
        `UPDATE version_dois SET error = ?, error_code = 'registrar_refused', error_at = ?,
           deposit_at = ?, mode = ?, deposit_status = ?, updated_at = ?,
           status = CASE status WHEN 'registered' THEN 'registered' ELSE 'failed' END ${guard}`,
      )
      .bind(
        d.error ?? 'Refused by the registrar',
        stamp,
        d.updatedAt,
        d.mode,
        d.status,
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
    // No longer "being registered" on the public page.
    if (row.status === 'pending') await deps.published(row.preprint_id)
  } else {
    // Submitted and waiting: only the clock moves.
    const r = await db
      .prepare(
        `UPDATE version_dois SET deposit_at = ?, mode = ?, deposit_status = ?, updated_at = ?
         ${guard}`,
      )
      .bind(d.updatedAt, d.mode, d.status, stamp, row.version_id, row.deposit_at)
      .run()
    return { changed: !!r.meta.changes, resend: null }
  }
  // Metadata changed while it was queued: the caller sends it, now that Doily takes changes.
  return { changed: true, resend: row.stale ? row.preprint_id : null }
}

/**
 * Ask Doily where a queued deposit stands and apply it, as the webhook would. At most once per
 * `CHECK_SECONDS` per row, the send counting as one, whoever asks; null when it was not asked.
 */
export async function checkDeposit(
  deps: DoiDeps,
  row: Pick<Row, 'version_id' | 'deposit_id'>,
): Promise<ApplyResult | null> {
  if (!deps.registrar || !row.deposit_id) return null
  const claimed = await deps.db
    .prepare(
      `UPDATE version_dois SET checked_at = ?
       WHERE version_id = ? AND deposit_id = ? AND deposit_status = 'queued'
         AND coalesce(checked_at, sent_at, '') < datetime('now', ?)`,
    )
    .bind(now(), row.version_id, row.deposit_id, `-${CHECK_SECONDS} seconds`)
    .run()
  if (!claimed.meta.changes) return null
  try {
    const d = await deps.registrar.get(row.deposit_id)
    if (d) return await applyDeposit(deps, d)
    await depositLost(deps, row.version_id, row.deposit_id)
  } catch (err) {
    console.error('[dois] check failed', row.version_id, err)
  }
  return null
}

/**
 * Doily has no record of a deposit it queued. A DOI never registered is refused, without the
 * DOI, so "Send again" makes it afresh (FRESH_MINT); a registered one keeps its DOI and is
 * deposited again as an update. Either way it leaves the poll, listed for staff.
 */
async function depositLost(deps: DoiDeps, versionId: string, depositId: string): Promise<void> {
  const { db } = deps
  const row = await db
    .prepare('SELECT * FROM version_dois WHERE version_id = ? AND deposit_id = ?')
    .bind(versionId, depositId)
    .first<Row>()
  if (!row) return
  const registered = row.status === 'registered'
  const message = registered
    ? `Doily has no record of the deposit of ${row.doi}. Send again to deposit it afresh.`
    : `Doily has no record of the deposit of ${row.doi}. Send again to register it afresh.`
  const keep = (col: string) => `${col} = CASE WHEN status = 'registered' THEN ${col} ELSE NULL END`
  const r = await db
    .prepare(
      `UPDATE version_dois SET deposit_status = NULL, deposit_id = NULL, error = ?,
         error_code = 'deposit_lost', error_at = ?, updated_at = ?,
         ${keep('doi')}, ${keep('mode')}, ${keep('deposit_at')},
         stale = CASE WHEN status = 'registered' THEN stale ELSE 0 END,
         status = CASE WHEN status = 'registered' THEN 'registered' ELSE 'failed' END
       WHERE version_id = ? AND deposit_id = ?`,
    )
    .bind(message, now(), now(), versionId, depositId)
    .run()
  if (!r.meta.changes) return
  await logDoiEvent(db, row, registered ? 'doi_update_failed' : 'doi_failed', {
    doi: row.doi,
    depositId,
    error: message,
  })
  // No longer "being registered" on the public page.
  if (!registered) await deps.published(row.preprint_id)
}

/**
 * Ask Doily about deposits sent a while ago and still queued, least recently asked first, a few
 * at a time: what a lost webhook, or none, would leave pending.
 */
export async function pollDois(deps: DoiDeps): Promise<number> {
  if (!deps.registrar) return 0
  const { results } = await deps.db
    .prepare(
      `SELECT version_id, deposit_id FROM version_dois
       WHERE deposit_status = 'queued' AND deposit_id IS NOT NULL
         AND sent_at < datetime('now', ?)
       ORDER BY checked_at IS NOT NULL, checked_at, sent_at LIMIT ?`,
    )
    .bind(`-${POLL_AFTER_SECONDS} seconds`, POLL_BATCH)
    .all<Pick<Row, 'version_id' | 'deposit_id'>>()
  let asked = 0
  for (const row of results) {
    const r = await checkDeposit(deps, row)
    if (r) asked++
    if (r?.resend) await syncDois(deps, { preprintId: r.resend })
  }
  return asked
}

/**
 * Moderators asked for a DOI to be sent again (after fixing what was wrong). False when there is
 * nothing it may send: a purged preprint's DOI that was never registered (`sendable`).
 */
export async function retryDoi(db: D1Database, versionId: string): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ?, ${FRESH_MINT},
         status = CASE status WHEN 'failed' THEN 'pending' ELSE status END
       WHERE version_id = ? AND ${sendable()}`,
    )
    .bind(new Date().toISOString(), now(), Date.now().toString(36), versionId)
    .run()
  return !!r.meta.changes
}

/**
 * What the staff area lists under DOIs: refused (a registered DOI whose update was refused too:
 * Crossref keeps the old record), waiting to be sent again after an error (shown at once, with
 * the reason), or pending for over an hour. `t`: an alias.
 */
export function doiTrouble(t = ''): string {
  const c = (col: string) => (t ? `${t}.${col}` : col)
  const since = `datetime(coalesce(${c('sent_at')}, ${c('changed_at')}, ${c('created_at')}))`
  return `((${c('status')} = 'failed'
    OR ${c('error_at')} IS NOT NULL
    OR (${c('status')} = 'pending' AND ${since} < datetime('now', '-1 hour')))
    AND ${sendable(t || 'version_dois')})`
}

/** A live DOI, registered or on its way, which "Register again" must not replace. */
const LIVE_DOI = `mode IS 'live' AND doi IS NOT NULL AND status != 'failed'`

/**
 * An admin asked for a version's DOI to be deposited again: a test or simulated one once the
 * project is live, or a refused one. The row starts over under a new idempotency key. A purged
 * preprint gets no new DOI.
 */
export async function registerAgain(
  db: D1Database,
  versionId: string,
): Promise<'reset' | 'live' | 'purged' | 'busy' | 'missing'> {
  const row = await db
    .prepare(
      `SELECT ${LIVE_DOI} AS live,
         EXISTS (SELECT 1 FROM preprints p
                 WHERE p.id = version_dois.preprint_id AND p.purged_at IS NOT NULL) AS purged
       FROM version_dois WHERE version_id = ?`,
    )
    .bind(versionId)
    .first<{ live: number; purged: number }>()
  if (!row) return 'missing'
  if (row.purged) return 'purged'
  if (row.live) return 'live'
  const r = await db
    .prepare(
      `UPDATE version_dois SET doi = NULL, deposit_id = NULL, mint_request = NULL,
         mint_key = version_id || ':' || ?, status = 'pending', stale = 1, mode = NULL,
         deposit_status = NULL, deposit_at = NULL, ${NO_ERROR}, sent_at = NULL,
         registered_at = NULL, checked_at = NULL, claimed_at = NULL, changed_at = ?,
         updated_at = ?
       WHERE version_id = ? AND NOT (${LIVE_DOI})
         AND (claimed_at IS NULL OR claimed_at < datetime('now', ?))`,
    )
    .bind(
      Date.now().toString(36),
      new Date().toISOString(),
      now(),
      versionId,
      `-${CLAIM_MINUTES} minutes`,
    )
    .run()
  return r.meta.changes ? 'reset' : 'busy'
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
  // `doiDeps` inside the promise: a wrong setting must not fail the request that asked.
  ctx.waitUntil(
    Promise.resolve()
      .then(() => syncDois(doiDeps(env), { preprintId }))
      .catch((err) => console.error('[dois] sync failed', preprintId, err)),
  )
}

/** The cron's share: every minute, ask Doily about queued deposits; every ten, send what is owed. */
export async function sweepDois(env: WorkerEnv, at = new Date()): Promise<void> {
  const sweep = at.getUTCMinutes() % 10 === 5
  const deps = doiDeps(env)
  if (deps.setup) {
    // Once per sweep, not every minute.
    if (sweep) console.error(`[dois] nothing sent: ${deps.setup.title}.`, deps.setup.detail)
    return
  }
  try {
    await pollDois(deps)
  } catch (err) {
    console.error('[dois] poll failed', err)
  }
  if (!sweep) return
  try {
    await syncDois(deps)
  } catch (err) {
    console.error('[dois] sweep failed', err)
  }
}
