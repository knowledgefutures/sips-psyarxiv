/**
 * The rolling OSF sync: until PsyArXiv stops taking submissions on OSF, what is posted, versioned,
 * edited or withdrawn there reaches this catalog within minutes, without a re-import.
 *
 * Each minute (the Worker's cron, when `OSF_SYNC` is "1") it asks OSF's public API for PsyArXiv
 * versions changed since its watermark, oldest first, and for each work among them reads every
 * public version with its contributors and file history, then writes that work's rows in one D1
 * batch: the same rows tools/osf/build.mjs writes for it, from the same functions
 * (tools/osf/model.mjs). It stops after about 40 seconds and goes on from there next minute.
 * Once caught up it looks every fifteen minutes.
 *
 * What this site changed on an imported preprint stands, as in a re-import: a claim, a journal
 * article named here, a withdrawal or removal made here, and a version accepted here (the work's
 * row, authors, subjects and search entry then stay as that version wrote them; OSF's versions
 * are still added). A purged preprint is left alone.
 *
 * It sees only what OSF shows anyone: accepted and withdrawn versions. Pending and rejected
 * submissions, moderators' actions and withdrawal requests need a provider token.
 *
 * OSF throttles per IP with a bare 429: the job then pauses, doubling from two minutes up to an
 * hour. Its state is `osf_records` `osf_sync`; Staff → OSF migration shows it.
 */
import {
  assertion,
  clean,
  groupWorks,
  peopleRegistry,
  permissionRows,
  ts,
  versionRecord,
  type OsfResource,
  type OsfWork,
} from '../../tools/osf/model.mjs'
import { markCatalogChanged } from './catalog/aggregates'
import type { WorkerEnv } from './env'
import { seedCopiesOf } from './mirror'

export const SYNC_KEY = 'osf_sync'
/** A day before the scrape the catalog was imported from finished (2026-10-17). */
export const SYNC_FROM = '2026-10-16T00:00:00'

const OSF = 'https://api.osf.io/v2'
const UA =
  'psyarxiv-migration/1 (Knowledge Futures; +https://github.com/knowledgefutures/sips-psyarxiv)'
/** OSF throttles bursts; this pace ran for hours without a 429 (tools/osf/scrape.mjs). */
const GAP_MS = 1300
const BUDGET_MS = 40_000
const LEASE_MS = 5 * 60_000
const PAGE = 50
/** Once caught up, how often to look again. */
const IDLE_MS = 15 * 60_000

export interface SyncState {
  /** Every version OSF changed at or before this (`date_modified`) is synced. */
  since: string
  leaseUntil?: number
  pausedUntil?: number
  backoffMs?: number
  lastRunAt?: string
  /** When a run last found nothing left to sync. */
  caughtUpAt?: string | null
  lastError?: string | null
  totals?: { works: number; newWorks: number; newVersions: number; withdrawn: number }
  /** The works the last run wrote, newest last. */
  recent?: string[]
  /** Works a run could not write, with why, newest last; the run went on without them. */
  failed?: { id: string; error: string; at: string }[]
}

export async function readSyncState(db: D1Database): Promise<SyncState> {
  const r = await db
    .prepare(`SELECT value FROM osf_records WHERE key = ?`)
    .bind(SYNC_KEY)
    .first<{ value: string }>()
  try {
    return { since: SYNC_FROM, ...(r ? (JSON.parse(r.value) as Partial<SyncState>) : {}) }
  } catch {
    return { since: SYNC_FROM }
  }
}

async function writeSyncState(db: D1Database, s: SyncState) {
  await db
    .prepare(
      `INSERT INTO osf_records (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    )
    .bind(SYNC_KEY, JSON.stringify(s))
    .run()
}

// --- OSF's API -------------------------------------------------------------------

export class Throttled extends Error {}

interface Page {
  data: OsfResource[]
  links?: { next?: string | null }
}

export interface OsfClient {
  /** One page; null when OSF says the thing is gone or hidden. */
  page(path: string): Promise<Page | null>
  /** Every page of a list; null as above. */
  all(path: string): Promise<OsfResource[] | null>
  /** A linked OSF project's access, as build.mjs records it (`osf_node_status`). */
  project(id: string): Promise<'public' | 'private' | 'deleted'>
}

export function osfClient(fetcher: typeof fetch = fetch, gapMs = GAP_MS): OsfClient {
  let nextAt = 0
  async function get(path: string): Promise<Response> {
    const wait = nextAt - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    nextAt = Date.now() + gapMs
    const url = path.startsWith('http') ? path : OSF + path
    if (!url.startsWith(OSF)) throw new Error(`not an OSF API address: ${url}`)
    const res = await fetcher(url, {
      headers: { 'User-Agent': UA, Accept: 'application/vnd.api+json' },
      signal: AbortSignal.timeout(30_000),
    })
    if (res.status === 429) throw new Throttled('OSF throttled')
    // OSF answers 401, 403 or 404 for something private, 410 for something deleted.
    if (!res.ok && ![401, 403, 404, 410].includes(res.status)) {
      throw new Error(`OSF answered ${res.status} for ${url}`)
    }
    return res
  }
  async function page(path: string): Promise<Page | null> {
    const res = await get(path)
    return res.ok ? ((await res.json()) as Page) : null
  }
  async function all(path: string): Promise<OsfResource[] | null> {
    const out: OsfResource[] = []
    let next: string | null | undefined = path
    while (next) {
      const p = await page(next)
      if (!p) return out.length ? out : null
      out.push(...p.data)
      next = p.links?.next
    }
    return out
  }
  async function project(id: string): Promise<'public' | 'private' | 'deleted'> {
    const res = await get(`/nodes/${encodeURIComponent(id)}/`)
    if (res.status === 410) return 'deleted'
    if (!res.ok) return 'private'
    const body = (await res.json()) as { data?: OsfResource }
    return body.data?.attributes['public'] ? 'public' : 'private'
  }
  return { page, all, project }
}

// --- One work --------------------------------------------------------------------

interface Existing {
  seq: number
  state: string
  source: string
  submitterId: string | null
  purgedAt: string | null
  nodeId: string | null
  nodeStatus: string | null
  /** A version accepted here (no OSF id) is the work's latest. */
  nativeLatest: number
}

interface Known {
  subjects: Map<string, string>
  licenses: Set<string>
}

export interface WorkResult {
  written: boolean
  isNew: boolean
  newVersions: number
  withdrawn: boolean
}

const doiOf = (v: OsfResource) =>
  String(v.links?.['preprint_doi'] ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '') || null
const downloadOf = (v: OsfResource) =>
  v.links?.['html'] ? `${String(v.links['html']).replace(/\/$/, '')}/download` : null
const fileIdOf = (v: OsfResource): string | null =>
  v.relationships?.['primary_file']?.data?.id ?? null
const nodeOf = (v: OsfResource): string | null => v.relationships?.['node']?.data?.id ?? null
const j = (v: unknown) => JSON.stringify(v ?? [])

/** A version's file revisions, oldest first, as build.mjs stores them (`file_history`). */
function fileHistoryOf(revs: OsfResource[]) {
  return revs
    .map((r) => {
      const mfr = String(r.links?.['render'] ?? '').split('/render?')[0]
      return {
        n: Number(r.id),
        at: ts(r.attributes['date_created']),
        size: (r.attributes['size'] as number | undefined) ?? null,
        url: (r.links?.['download'] as string | undefined) ?? null,
        ...(mfr && mfr !== 'https://mfr.osf.io' ? { mfr } : {}),
      }
    })
    .sort((a, b) => a.n - b.n)
}

/**
 * Reads one work from OSF and writes it. Nothing is written for a work OSF no longer shows, a
 * purged one, or one that began here.
 */
export async function syncWork(
  env: WorkerEnv,
  osf: OsfClient,
  guid: string,
  known: Known,
): Promise<WorkResult> {
  const none = { written: false, isNew: false, newVersions: 0, withdrawn: false }
  const db = env.DB
  const listed = await osf.all(`/preprints/${guid}/versions/?embed=contributors&page[size]=100`)
  if (!listed?.length) return none
  const { catalog } = groupWorks(listed)
  const w: OsfWork | undefined = catalog.find((x) => x.id === guid)
  if (!w) return none

  const existing = await db
    .prepare(
      `SELECT seq, state, source, submitter_id AS submitterId, purged_at AS purgedAt,
         osf_node_id AS nodeId, osf_node_status AS nodeStatus,
         coalesce((SELECT max(v.version) FROM preprint_versions v
                   WHERE v.preprint_id = p.id AND v.osf_id IS NULL), 0) AS nativeLatest
       FROM preprints p WHERE id = ?`,
    )
    .bind(guid)
    .first<Existing>()
  if (existing && (existing.source !== 'osf' || existing.purgedAt)) return none
  const { results: had } = await db
    .prepare(
      `SELECT id, version, osf_id AS osfId, file_history IS NOT NULL AS hasFiles
       FROM preprint_versions WHERE preprint_id = ?`,
    )
    .bind(guid)
    .all<{ id: string; version: number; osfId: string | null; hasFiles: number }>()
  const hadIds = new Map(had.map((h) => [h.id, h]))
  const nativeNumbers = new Set(had.filter((h) => !h.osfId).map((h) => h.version))

  // Contributor lists the embed cut at 10, and the file history of each version not yet held.
  const extra = new Map<string, OsfResource[]>()
  for (const v of w.versions) {
    const c = v.embeds?.['contributors']
    if ((c?.links?.meta?.total ?? 0) > (c?.data?.length ?? 0)) {
      const list = await osf.all(`/preprints/${v.id}/contributors/?page[size]=100&embed=users`)
      if (list) extra.set(v.id, list)
    }
  }
  const files = new Map<string, OsfResource[] | null>()
  for (const v of w.versions) {
    const fileId = fileIdOf(v)
    if (fileId && !hadIds.get(v.id)?.hasFiles) {
      files.set(v.id, await osf.all(`/files/${fileId}/versions/?page[size]=100`))
    }
  }

  const { people, authorsOf: authorsWith } = peopleRegistry()
  const authorsOf = (v: OsfResource) => authorsWith(v, extra)
  const subjectIds = (v: OsfResource) =>
    [
      ...new Set(((v.attributes['subjects'] ?? []) as { id: string }[][]).flat().map((s) => s.id)),
    ].filter((s) => known.subjects.has(s))
  const license = (v: OsfResource): string | null => {
    const id = v.relationships?.['license']?.data?.id ?? null
    return id && known.licenses.has(id) ? id : null
  }

  const c = w.current
  const a = c.attributes
  const osfWithdrawn = a['reviews_state'] === 'withdrawn'
  const authors = authorsOf(c)
  const subjects = subjectIds(c)
  const nodeId = nodeOf(c) ?? w.versions.map(nodeOf).find(Boolean) ?? null
  const firstPosted = ts(
    w.versions[0]!.attributes['date_published'] ?? w.versions[0]!.attributes['date_created'],
  )
  const keepWithdrawal = existing?.state === 'withdrawn'
  // A version accepted here after OSF's latest keeps the work as that version made it.
  const keepWork = !!existing && existing.nativeLatest > (a['version'] as number)
  const admin = [...(extra.get(c.id) ?? c.embeds?.['contributors']?.data ?? [])]
    .sort(
      (x: OsfResource, y: OsfResource) =>
        (x.attributes['index'] ?? 0) - (y.attributes['index'] ?? 0),
    )
    .find((x: OsfResource) => x.attributes['permission'] === 'admin')
  const adminId: string | null =
    admin?.relationships?.users?.data?.id ?? admin?.embeds?.users?.data?.id ?? null

  const stmts: D1PreparedStatement[] = []

  for (const p of people.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO people (id, name, given_name, family_name, orcid, osf_created_at, orcid_verified, affiliation, profile)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, given_name = excluded.given_name,
             family_name = excluded.family_name, orcid = excluded.orcid,
             osf_created_at = excluded.osf_created_at, orcid_verified = excluded.orcid_verified,
             affiliation = excluded.affiliation, profile = excluded.profile
           WHERE people.user_id IS NULL`,
        )
        .bind(
          p.id,
          p.name,
          p.givenName,
          p.familyName,
          p.orcid,
          p.createdAt,
          p.orcidVerified ? 1 : 0,
          p.affiliation,
          p.profile ? JSON.stringify(p.profile) : null,
        ),
    )
  }

  // The work's row: OSF's metadata unless a version accepted here is newer; OSF's withdrawal
  // unless one was made here; OSF's journal DOI unless the preprint was claimed here.
  const work: Record<string, unknown> = {
    first_posted_at: firstPosted,
    osf_url: c.links?.['html'] ?? null,
    osf_download_url: downloadOf(c),
    osf_submitter_id: adminId ? `osf:${adminId}` : null,
    osf_node_id: nodeId,
    // Looked up once per project; a project linked later is looked up then.
    osf_node_status: !nodeId
      ? null
      : existing?.nodeStatus && existing.nodeId === nodeId
        ? existing.nodeStatus
        : await osf.project(nodeId),
  }
  if (!keepWork) {
    Object.assign(work, {
      title: clean(a['title']) || '(untitled)',
      abstract: clean(a['description']) || null,
      current_version: a['version'],
      version_posted_at: ts(a['date_published'] ?? a['date_created']),
      modified_at: ts(a['date_modified']),
      license_id: license(c),
      has_coi: a['has_coi'] == null ? null : a['has_coi'] ? 1 : 0,
      coi_statement: clean(a['conflict_of_interest_statement']) || null,
      data_status: assertion(a['has_data_links']),
      data_links: j(a['data_links']),
      prereg_status: assertion(a['has_prereg_links']),
      prereg_links: j(a['prereg_links']),
      tags: j(a['tags']),
      author_count: authors.length,
      first_author: authors[0]?.name ?? null,
    })
  }
  if (!keepWithdrawal) {
    Object.assign(work, {
      state: osfWithdrawn ? 'withdrawn' : 'published',
      withdrawn_at: osfWithdrawn ? ts(a['date_withdrawn']) : null,
      withdrawal_reason: osfWithdrawn ? clean(a['withdrawal_justification']) || 'Withdrawn' : null,
      // OSF takes a withdrawn preprint's files down: withdrawn here, files removed.
      removed_at: osfWithdrawn ? ts(a['date_withdrawn']) : null,
      removal_category: osfWithdrawn ? 'osf' : null,
    })
  }
  if (!existing?.submitterId) work['publication_doi'] = clean(a['doi']) || null

  if (existing) {
    const cols = Object.keys(work)
    stmts.push(
      db
        .prepare(`UPDATE preprints SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .bind(...cols.map((k) => work[k] ?? null), guid),
    )
  } else {
    const row: Record<string, unknown> = { id: guid, source: 'osf', ...work }
    const cols = Object.keys(row)
    stmts.push(
      db
        .prepare(
          `INSERT INTO preprints (${cols.join(', ')}, seq)
           VALUES (${cols.map(() => '?').join(', ')}, (SELECT coalesce(max(seq), 0) + 1 FROM preprints))`,
        )
        .bind(...cols.map((k) => row[k] ?? null)),
    )
  }

  // Each public version, with its own metadata, authors and subjects.
  let newVersions = 0
  for (const v of w.versions) {
    const va = v.attributes
    if (nativeNumbers.has(va['version'] as number)) continue
    if (!hadIds.has(v.id)) newVersions++
    const vw = va['reviews_state'] === 'withdrawn'
    const record = versionRecord(v, { authors: authorsOf(v), subjects: subjectIds(v), people })
    const m = record.metadata
    const revs = files.get(v.id)
    const history = revs?.length ? JSON.stringify(fileHistoryOf(revs)) : null
    stmts.push(
      db
        .prepare(
          `INSERT INTO preprint_versions (id, preprint_id, version, title, doi, posted_at, state,
             withdrawn_at, withdrawal_reason, osf_id, osf_file_id, osf_download_url, file_revisions,
             file_history, abstract, license_id, has_coi, coi_statement, data_status, data_links,
             prereg_status, prereg_links, tags)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET version = excluded.version, title = excluded.title,
             doi = excluded.doi, posted_at = excluded.posted_at, state = excluded.state,
             withdrawn_at = excluded.withdrawn_at, withdrawal_reason = excluded.withdrawal_reason,
             osf_file_id = excluded.osf_file_id, osf_download_url = excluded.osf_download_url,
             file_revisions = coalesce(excluded.file_revisions, preprint_versions.file_revisions),
             file_history = coalesce(excluded.file_history, preprint_versions.file_history),
             abstract = excluded.abstract, license_id = excluded.license_id,
             has_coi = excluded.has_coi, coi_statement = excluded.coi_statement,
             data_status = excluded.data_status, data_links = excluded.data_links,
             prereg_status = excluded.prereg_status, prereg_links = excluded.prereg_links,
             tags = excluded.tags`,
        )
        .bind(
          v.id,
          guid,
          va['version'],
          clean(va['title']) || '(untitled)',
          doiOf(v),
          ts(va['date_published'] ?? va['date_created']),
          vw ? 'withdrawn' : 'published',
          vw ? ts(va['date_withdrawn']) : null,
          vw ? clean(va['withdrawal_justification']) || 'Withdrawn' : null,
          v.id,
          fileIdOf(v),
          downloadOf(v),
          revs === undefined ? null : (revs?.length ?? null),
          history,
          m.abstract,
          m.licenseId && known.licenses.has(m.licenseId) ? m.licenseId : null,
          m.hasCoi == null ? null : m.hasCoi ? 1 : 0,
          m.coiStatement,
          m.dataStatus,
          j(m.dataLinks),
          m.preregStatus,
          j(m.preregLinks),
          j(m.tags),
        ),
      db.prepare('DELETE FROM version_authors WHERE version_id = ?').bind(v.id),
      db.prepare('DELETE FROM version_subjects WHERE version_id = ?').bind(v.id),
    )
    for (const x of record.authors) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO version_authors (version_id, position, person_id, name, given_name, family_name, orcid, affiliation)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            x.versionId,
            x.position,
            x.personId,
            x.name,
            x.givenName,
            x.familyName,
            x.orcid,
            x.affiliation,
          ),
      )
    }
    for (const x of record.subjects) {
      stmts.push(
        db
          .prepare('INSERT OR IGNORE INTO version_subjects (version_id, subject_id) VALUES (?, ?)')
          .bind(x.versionId, x.subjectId),
      )
    }
  }

  // A withdrawal made here covers the versions OSF still shows as posted.
  if (keepWithdrawal) {
    stmts.push(
      db
        .prepare(
          `UPDATE preprint_versions SET state = 'withdrawn',
             withdrawn_at = coalesce(withdrawn_at, (SELECT withdrawn_at FROM preprints WHERE id = ?))
           WHERE preprint_id = ? AND state = 'published'`,
        )
        .bind(guid, guid),
    )
  }

  if (!keepWork) {
    stmts.push(
      db.prepare('DELETE FROM preprint_authors WHERE preprint_id = ?').bind(guid),
      ...authors.map((au, pos) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position) VALUES (?, ?, ?)',
          )
          .bind(guid, au.personId, pos),
      ),
      db.prepare('DELETE FROM preprint_subjects WHERE preprint_id = ?').bind(guid),
      ...subjects.map((s) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id) VALUES (?, ?)',
          )
          .bind(guid, s),
      ),
      db
        .prepare('DELETE FROM preprints_fts WHERE rowid = (SELECT seq FROM preprints WHERE id = ?)')
        .bind(guid),
      db
        .prepare(
          `INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
           VALUES ((SELECT seq FROM preprints WHERE id = ?), ?, ?, ?, ?, ?)`,
        )
        .bind(
          guid,
          a['title'] ?? null,
          a['description'] ?? null,
          authors.map((x) => x.name).join('; '),
          ((a['tags'] ?? []) as string[]).join('; '),
          subjects.map((s) => known.subjects.get(s)).join('; '),
        ),
    )
  }

  // Who could edit it on OSF (src/worker/submissions/access.ts), and its files for copying.
  stmts.push(db.prepare('DELETE FROM preprint_permissions WHERE preprint_id = ?').bind(guid))
  for (const p of permissionRows([w], extra)) {
    stmts.push(
      db
        .prepare(
          'INSERT OR REPLACE INTO preprint_permissions (preprint_id, person_id, permission) VALUES (?, ?, ?)',
        )
        .bind(p.preprintId, p.personId, p.permission),
    )
  }
  stmts.push(seedCopiesOf(db, guid))

  const isNew = !existing
  const withdrawn = osfWithdrawn && !keepWithdrawal
  // A new work, version or withdrawal is on the preprint's record; an edit is not.
  if (isNew || newVersions || withdrawn) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, data)
           VALUES (?, 'preprint', ?, NULL, 'osf_synced', ?, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          guid,
          existing?.state ?? null,
          keepWithdrawal || osfWithdrawn ? 'withdrawn' : 'published',
          JSON.stringify({
            source: 'osf',
            sync: true,
            version: a['version'],
            newVersions,
            ...(isNew ? { added: true } : {}),
          }),
        ),
    )
  }

  await db.batch(stmts)
  return { written: true, isNew, newVersions, withdrawn }
}

// --- A run ------------------------------------------------------------------------

/** The works among changed versions, in the order their first change appears. */
export function plan(items: OsfResource[]): string[] {
  const order: string[] = []
  for (const v of items) {
    const g = v.id.split('_v')[0]!
    if (!order.includes(g)) order.push(g)
  }
  return order
}

/**
 * The new watermark once the works in `done` are synced: the last change before the first one
 * whose work is not done. Changes after it come again next time.
 */
export function watermark(items: OsfResource[], done: Set<string>, since: string): string {
  let mark = since
  for (const v of items) {
    if (!done.has(v.id.split('_v')[0]!)) break
    mark = String(v.attributes['date_modified'])
  }
  return mark
}

export async function syncFromOsf(
  env: WorkerEnv,
  o: { fetcher?: typeof fetch; gapMs?: number; budgetMs?: number } = {},
): Promise<void> {
  if (env.OSF_SYNC !== '1') return
  const db = env.DB
  const state = await readSyncState(db)
  const started = Date.now()
  if ((state.leaseUntil ?? 0) > started || (state.pausedUntil ?? 0) > started) return
  if (state.caughtUpAt && state.lastRunAt && started - Date.parse(state.lastRunAt) < IDLE_MS) {
    return
  }
  state.leaseUntil = started + LEASE_MS
  await writeSyncState(db, state)

  const osf = osfClient(o.fetcher, o.gapMs ?? GAP_MS)
  const budget = o.budgetMs ?? BUDGET_MS
  const totals = state.totals ?? { works: 0, newWorks: 0, newVersions: 0, withdrawn: 0 }
  const recent: string[] = []
  let wrote = false
  try {
    const page = await osf.page(
      `/providers/preprints/psyarxiv/preprints/?filter[date_modified][gt]=${encodeURIComponent(state.since)}&sort=date_modified&page[size]=${PAGE}`,
    )
    const items = page?.data ?? []
    if (!items.length) {
      state.caughtUpAt = new Date().toISOString()
    } else {
      state.caughtUpAt = null
      const [subjectRows, licenseRows] = await db.batch([
        db.prepare('SELECT id, name FROM subjects'),
        db.prepare('SELECT id FROM licenses'),
      ])
      const known: Known = {
        subjects: new Map(
          (subjectRows!.results as { id: string; name: string }[]).map((s) => [s.id, s.name]),
        ),
        licenses: new Set((licenseRows!.results as { id: string }[]).map((l) => l.id)),
      }
      const done = new Set<string>()
      for (const guid of plan(items)) {
        if (Date.now() - started > budget) break
        let r: WorkResult
        try {
          r = await syncWork(env, osf, guid, known)
        } catch (err) {
          if (err instanceof Throttled) throw err
          // One work OSF or D1 can't take must not hold up the rest: noted, and passed over.
          const error = String(err instanceof Error ? err.message : err).slice(0, 200)
          console.error('[osf-sync]', guid, err)
          state.failed = [
            ...(state.failed ?? []),
            { id: guid, error, at: new Date().toISOString() },
          ].slice(-50)
          done.add(guid)
          continue
        }
        done.add(guid)
        if (r.written) {
          wrote = true
          recent.push(guid)
          totals.works++
          if (r.isNew) totals.newWorks++
          totals.newVersions += r.newVersions
          if (r.withdrawn) totals.withdrawn++
        }
      }
      state.since = watermark(items, done, state.since)
    }
    state.lastError = null
    delete state.backoffMs
  } catch (err) {
    if (err instanceof Throttled) {
      const backoff = Math.min((state.backoffMs ?? 60_000) * 2, 60 * 60_000)
      state.backoffMs = backoff
      state.pausedUntil = Date.now() + backoff
      state.lastError = `OSF throttled; paused ${Math.round(backoff / 60_000)} min`
    } else {
      state.lastError = String(err instanceof Error ? err.message : err).slice(0, 300)
      console.error('[osf-sync]', err)
    }
  } finally {
    state.leaseUntil = 0
    state.lastRunAt = new Date().toISOString()
    state.totals = totals
    if (recent.length) state.recent = [...(state.recent ?? []), ...recent].slice(-20)
    await writeSyncState(db, state)
    if (wrote) await markCatalogChanged(db)
  }
  if (recent.length) console.log(`[osf-sync] ${recent.length} works, since ${state.since}`)
}
