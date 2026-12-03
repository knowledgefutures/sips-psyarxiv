/**
 * `GET /api/dois/:id`: where each of a preprint's version DOIs, and its base DOI, stands, for the
 * pages that poll while one is being registered. Uncached and public: version, state, the DOI once registered,
 * and whether it is a test DOI; nothing of Doily's errors.
 *
 * A reader's poll is also a nudge: a queued deposit not asked about for `CHECK_SECONDS` is
 * checked with Doily after the answer goes (`checkDeposit` lets one ask through per row), so a
 * copy that gets no webhook, or a local one, still sees its DOIs register.
 */
import { publicDoiState, type DoiStatusResponse } from '~/shared/dois'

import { POLICIES, purge, recordPathsFor } from '../cache'
import type { WorkerEnv } from '../env'
import { checkDeposit, CHECK_SECONDS, type DoiDeps, type Row } from './sync'

type StatusRow = Pick<
  Row,
  | 'version_id'
  | 'version'
  | 'kind'
  | 'doi'
  | 'status'
  | 'mode'
  | 'deposit_id'
  | 'deposit_status'
  | 'checked_at'
  | 'sent_at'
> & { due: number; fresh: number }

export async function doiStatus(
  env: Pick<WorkerEnv, 'APP_URL'>,
  deps: DoiDeps,
  ctx: { waitUntil(p: Promise<unknown>): void },
  preprintId: string,
): Promise<DoiStatusResponse> {
  const { results } = await deps.db
    .prepare(
      `SELECT version_id, version, kind, doi, status, mode, deposit_id, deposit_status, checked_at,
         sent_at,
         status = 'pending' AND deposit_status = 'queued'
           AND coalesce(checked_at, sent_at, '') < datetime('now', ?) AS due,
         status = 'registered' AND registered_at > datetime('now', ?) AS fresh
       FROM version_dois WHERE preprint_id = ? ORDER BY version`,
    )
    .bind(`-${CHECK_SECONDS} seconds`, `-${POLICIES.record.fresh} seconds`, preprintId)
    .all<StatusRow>()
  for (const row of results) {
    if (row.due && deps.registrar) ctx.waitUntil(checkDeposit(deps, row).catch(logError))
  }
  // Registered elsewhere (the cron, a webhook) since this colo cached the record: the next load
  // here reads it fresh. The record only: every reader of the page asks this, and dropping the
  // lists and the stats each time would recount them for five minutes.
  if (results.some((r) => r.fresh)) {
    ctx.waitUntil(purge(env, recordPathsFor(preprintId)).catch(logError))
  }
  const base = results.find((r) => r.kind === 'base')
  return {
    canRegister: !!deps.registrar,
    versions: results.filter((r) => r.kind !== 'base').map(publicDoiState),
    base: base ? publicDoiState(base) : null,
  }
}

const logError = (err: unknown) => console.error('[dois] status', err)
