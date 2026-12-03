#!/usr/bin/env node
/**
 * Scrape PsyArXiv from the OSF API, raw, for the migration.
 *
 *   node tools/osf/scrape.mjs [phase…]        # default: every phase, in order
 *   OSF_OUT=~/psyarxiv-osf node tools/osf/scrape.mjs preprints
 *
 * Phases (each resumable: a page already on disk is not fetched again):
 *
 *   preprints     every version record on the provider, with contributors and their users
 *                 embedded (account age, ORCID). With a provider role this includes rejected
 *                 and pending submissions. Sorted by date_created so new submissions append at
 *                 the end instead of shifting earlier pages.
 *   contributors  the full list for preprints whose embedded list was cut at 10.
 *   actions       every review action (submit, accept, reject, withdraw…) with its comment.
 *   version_actions  the same, per version, for versions the global list omits (most of them).
 *   withdrawals   every withdrawal request, with the requester's comment, whatever the outcome.
 *   moderators    the moderator roster.
 *   taxonomy      the provider's subject tree.
 *   licenses      the provider's licenses.
 *   provider      the provider record (settings, advisory board, footer links) and small lists.
 *   withdrawal_actions  each withdrawal request's actions: the moderator's decision and comment.
 *   nodes         the OSF project linked to each preprint (supplements), whatever its access.
 *   files         each version's primary file and its revision history (one call each; long).
 *   metrics       view and download totals per version, as a dated snapshot (one call each; long).
 *
 * A delta (`OSF_SINCE=2026-10-17`, a date or time): `preprints` lists only versions created or
 * changed since then (OSF's `date_modified`, which a decision moves too), `actions` only actions
 * since then, `version_actions` runs for every version listed (the global list omits most), and
 * `withdrawal_actions` only for requests created or changed since then (the request list itself
 * is short and has no filter for that, so it is fetched whole). Use a new `OSF_OUT`: pages
 * already on disk are skipped, and an old folder's pages hold the old states.
 * `tools/osf/delta.mjs` builds insert-only rows from it.
 *
 * Output: `$OSF_OUT` (default `~/psyarxiv-osf`), outside the repo — a few hundred MB that changes
 * constantly while running. One gzipped JSON:API page per file, untouched; the importer reads
 * them. `scrape.log` records every request.
 *
 * The token (OSF_API_TOKEN, from the environment or the repo's .env) belongs to a provider
 * admin and can accept, reject and withdraw. This script refuses anything but GET.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  appendFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

const API = 'https://api.osf.io/v2'
const PROVIDER = 'psyarxiv'
const OUT = resolve(
  (process.env.OSF_OUT ?? join(homedir(), 'psyarxiv-osf')).replace(/^~/, homedir()),
)
const SINCE = process.env.OSF_SINCE ?? null
if (SINCE && Number.isNaN(Date.parse(SINCE))) throw new Error(`OSF_SINCE is not a date: ${SINCE}`)
const CONCURRENCY = Number(process.env.OSF_CONCURRENCY ?? 3)
const UA =
  'psyarxiv-migration/1 (Knowledge Futures; +https://github.com/knowledgefutures/sips-psyarxiv)'

function token() {
  if (process.env.OSF_API_TOKEN) return process.env.OSF_API_TOKEN
  for (const p of [join(import.meta.dirname, '../../.env')]) {
    if (!existsSync(p)) continue
    const line = readFileSync(p, 'utf8')
      .split('\n')
      .find((l) => l.startsWith('OSF_API_TOKEN='))
    if (line) return line.slice('OSF_API_TOKEN='.length).trim()
  }
  throw new Error('OSF_API_TOKEN not set (environment or sips/psyarxiv/.env)')
}
const TOKEN = token()

mkdirSync(OUT, { recursive: true })
const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}`
  appendFileSync(join(OUT, 'scrape.log'), line + '\n')
  console.log(line)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Pacing. OSF rate-limits at its edge with a bare 429 and no Retry-After, after roughly 240
 * requests in two minutes from one client, and fast calls at 1/s still trip it. So requests start at most every MIN_INTERVAL_MS (1.3 s)
 * across all workers, and a 429 pauses every worker together, for a backoff that doubles on
 * each consecutive 429 (30 s up to 15 min) and resets on the next success.
 */
const MIN_INTERVAL_MS = Number(process.env.OSF_MIN_INTERVAL_MS ?? 1300)
let nextStart = 0
let pausedUntil = 0
let backoffMs = 30_000

async function gate() {
  for (;;) {
    const now = Date.now()
    const wait = Math.max(pausedUntil, nextStart) - now
    if (wait <= 0) break
    await sleep(wait)
  }
  nextStart = Date.now() + MIN_INTERVAL_MS
}

/** GET with retries. Throws on anything but GET, by construction: there is no method argument. */
async function get(url, attempt = 1) {
  const full = url.startsWith('http') ? url : API + url
  if (!full.startsWith(API)) throw new Error(`refusing non-OSF URL ${full}`)
  await gate()
  const started = Date.now()
  let res
  try {
    res = await fetch(full, {
      method: 'GET',
      headers: {
        // OSF_API_TOKEN=none sends no token: enough for public data (the metrics phase).
        ...(TOKEN === 'none' ? {} : { Authorization: `Bearer ${TOKEN}` }),
        'User-Agent': UA,
        Accept: 'application/vnd.api+json',
      },
      signal: AbortSignal.timeout(180_000),
    })
  } catch (err) {
    if (attempt >= 6) throw err
    const wait = 2 ** attempt * 1000
    log(`  network error (${err.message}) on ${full}; retry ${attempt} in ${wait / 1000}s`)
    await sleep(wait)
    return get(url, attempt + 1)
  }
  if (res.status === 429) {
    if (attempt >= 40) throw new Error(`still throttled after ${attempt} attempts: ${full}`)
    // Only the first worker to see this 429 extends the pause; the rest just wait on it.
    if (Date.now() >= pausedUntil) {
      const retryAfter = Number(res.headers.get('retry-after')) * 1000
      const wait = retryAfter || backoffMs
      pausedUntil = Date.now() + wait
      backoffMs = Math.min(backoffMs * 2, 15 * 60_000)
      log(`  429 (throttled); all requests paused ${Math.round(wait / 1000)}s`)
    }
    return get(url, attempt + 1)
  }
  if (res.status >= 500) {
    if (attempt >= 8) throw new Error(`${res.status} after ${attempt} attempts: ${full}`)
    const wait = 2 ** attempt
    log(`  ${res.status} on ${full}; retry ${attempt} in ${wait}s`)
    await sleep(wait * 1000)
    return get(url, attempt + 1)
  }
  if (!res.ok) throw new Error(`${res.status} ${full}: ${(await res.text()).slice(0, 200)}`)
  backoffMs = 30_000
  const body = await res.json()
  return { body, ms: Date.now() - started }
}

function save(path, body) {
  mkdirSync(join(OUT, path, '..'), { recursive: true })
  writeFileSync(join(OUT, path), gzipSync(JSON.stringify(body)))
}

export function readPage(path) {
  return JSON.parse(gunzipSync(readFileSync(join(OUT, path))).toString('utf8'))
}

/** Run tasks with a fixed number in flight. */
async function pool(items, worker) {
  let next = 0
  let done = 0
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await worker(items[i], i)
      done++
      if (done % 25 === 0 || done === items.length) log(`  ${done}/${items.length}`)
    }
  })
  await Promise.all(runners)
}

/**
 * A paged list: read page 1 for the total, then fetch every page by number, skipping pages
 * already on disk. Page-number paging over a list sorted by creation date is stable except at
 * the end, where new records append; the importer dedupes by id.
 */
async function pagedList(name, path, perPage = 100) {
  const sep = path.includes('?') ? '&' : '?'
  const url = (n) => `${path}${sep}page[size]=${perPage}&page=${n}`
  const first = await get(url(1))
  save(`${name}/0001.json.gz`, first.body)
  const total = first.body.links?.meta?.total ?? first.body.data.length
  const pages = Math.max(1, Math.ceil(total / perPage))
  log(`${name}: ${total} records, ${pages} pages (page 1 took ${first.ms} ms)`)
  const todo = []
  for (let n = 2; n <= pages; n++) {
    const file = `${name}/${String(n).padStart(4, '0')}.json.gz`
    if (!existsSync(join(OUT, file))) todo.push({ n, file })
  }
  if (todo.length < pages - 1) log(`${name}: ${pages - 1 - todo.length} pages already on disk`)
  await pool(todo, async ({ n, file }) => {
    const { body } = await get(url(n))
    save(file, body)
  })
  writeFileSync(
    join(OUT, `${name}/meta.json`),
    JSON.stringify({ total, pages, perPage, finishedAt: new Date().toISOString() }),
  )
}

const PHASES = {
  async preprints() {
    await pagedList(
      'preprints',
      `/providers/preprints/${PROVIDER}/preprints/?sort=date_created&embed=contributors` +
        (SINCE ? `&filter[date_modified][gte]=${SINCE}` : ''),
    )
  },

  /** Contributor lists the embed cut short (it returns 10). */
  async contributors() {
    const dir = join(OUT, 'preprints')
    const need = []
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.json.gz'))
      .sort()) {
      for (const p of readPage(`preprints/${f}`).data) {
        const c = p.embeds?.contributors
        const total = c?.links?.meta?.total ?? 0
        if (total > (c?.data?.length ?? 0)) need.push(p.id)
      }
    }
    const todo = need.filter((id) => !existsSync(join(OUT, `contributors/${id}.json.gz`)))
    log(
      `contributors: ${need.length} preprints with more than the embedded 10, ${todo.length} to fetch`,
    )
    await pool(todo, async (id) => {
      const pages = []
      let url = `/preprints/${id}/contributors/?page[size]=100&embed=users`
      while (url) {
        const { body } = await get(url)
        pages.push(...body.data)
        url = body.links?.next ?? null
      }
      save(`contributors/${id}.json.gz`, { data: pages })
    })
  },

  async actions() {
    await pagedList(
      'actions',
      '/actions/reviews/?sort=date_created' + (SINCE ? `&filter[date_created][gte]=${SINCE}` : ''),
    )
  },

  /**
   * Review actions per version, for versions the global list above has nothing for. That list
   * silently omits about two thirds of versions (44,206 on 2026-10-19), while each preprint's own
   * review_actions returns them. Newest versions first, so recent years land early. A delta
   * (`OSF_SINCE`) fetches every listed version's: a version the global list has some actions for
   * may still be missing others.
   */
  async version_actions() {
    const covered = new Set()
    const actionPages =
      SINCE || !existsSync(join(OUT, 'actions')) ? [] : readdirSync(join(OUT, 'actions'))
    for (const f of actionPages.filter((f) => f.endsWith('.json.gz'))) {
      for (const a of readPage(`actions/${f}`).data) {
        const t = a.relationships?.target?.data?.id
        if (t) covered.add(t)
      }
    }
    const versions = []
    for (const f of readdirSync(join(OUT, 'preprints')).filter((f) => f.endsWith('.json.gz'))) {
      for (const p of readPage(`preprints/${f}`).data) {
        if (!covered.has(p.id)) versions.push({ id: p.id, at: p.attributes.date_created ?? '' })
      }
    }
    versions.sort((a, b) => b.at.localeCompare(a.at))
    // Resumable: a version is fetched again if it has no file yet, or its file records an error.
    let retrying = 0
    const todo = versions.filter((v) => {
      const path = `version_actions/${v.id}.json.gz`
      if (!existsSync(join(OUT, path))) return true
      if (!readPage(path).error) return false
      retrying++
      return true
    })
    log(
      `version_actions: ${versions.length} versions without actions, ${todo.length} to fetch (${retrying} earlier errors)`,
    )
    await pool(todo, async ({ id }) => {
      try {
        const data = []
        let url = `/preprints/${id}/review_actions/?page[size]=100`
        while (url) {
          const { body } = await get(url)
          data.push(...body.data)
          url = body.links?.next ?? null
        }
        save(`version_actions/${id}.json.gz`, { data })
      } catch (err) {
        save(`version_actions/${id}.json.gz`, {
          data: [],
          error: String(err.message).slice(0, 200),
        })
      }
    })
  },

  async withdrawals() {
    await pagedList(
      'withdrawals',
      `/providers/preprints/${PROVIDER}/withdraw_requests/?embed=target`,
    )
  },

  async moderators() {
    await pagedList('moderators', `/providers/preprints/${PROVIDER}/moderators/?embed=user`)
  },

  async taxonomy() {
    await pagedList('taxonomy', `/providers/preprints/${PROVIDER}/taxonomies/`)
  },

  async licenses() {
    await pagedList('licenses', `/providers/preprints/${PROVIDER}/licenses/`)
  },

  /** The provider's own record and settings, and its small related lists. */
  async provider() {
    const { body } = await get(`/providers/preprints/${PROVIDER}/`)
    save('provider/provider.json.gz', body)
    for (const rel of [
      'highlighted_subjects',
      'highlighted_taxonomies',
      'citation_styles',
      'licenses_acceptable',
      'brand',
    ]) {
      const href = body.data.relationships?.[rel]?.links?.related?.href
      if (!href) continue
      const pages = []
      let url = href
      while (url) {
        const { body: page } = await get(url)
        pages.push(...(Array.isArray(page.data) ? page.data : [page.data]))
        url = page.links?.next ?? null
      }
      save(`provider/${rel}.json.gz`, { data: pages })
    }
    log('provider: record and related lists saved')
  },

  /** Each withdrawal request's own actions: the moderator's decision and any comment on it. */
  async withdrawal_actions() {
    const ids = []
    for (const f of readdirSync(join(OUT, 'withdrawals')).filter((f) => f.endsWith('.json.gz'))) {
      for (const r of readPage(`withdrawals/${f}`).data) {
        const a = r.attributes
        const changed = [a.created, a.modified, a.date_last_transitioned]
          .filter(Boolean)
          .sort()
          .at(-1)
        if (!SINCE || (changed && Date.parse(changed + 'Z') >= Date.parse(SINCE))) ids.push(r.id)
      }
    }
    const todo = [...new Set(ids)].filter(
      (id) => !existsSync(join(OUT, `withdrawal_actions/${id}.json.gz`)),
    )
    log(`withdrawal_actions: ${ids.length} requests, ${todo.length} to fetch`)
    await pool(todo, async (id) => {
      const { body } = await get(`/requests/${id}/actions/?page[size]=100`)
      save(`withdrawal_actions/${id}.json.gz`, body)
    })
  },

  /**
   * The OSF project linked to a preprint (its supplements: data, materials, code). OSF Projects
   * are being sunset in November 2026, so the record of what was linked
   * is worth having whatever we decide to do with the contents. Private projects answer 403/404
   * and are recorded as such.
   */
  async nodes() {
    const ids = new Set()
    for (const f of readdirSync(join(OUT, 'preprints')).filter((f) => f.endsWith('.json.gz'))) {
      for (const p of readPage(`preprints/${f}`).data) {
        const n = p.relationships?.node?.data?.id
        if (n) ids.add(n)
      }
    }
    const todo = [...ids].filter((id) => !existsSync(join(OUT, `nodes/${id}.json.gz`)))
    log(`nodes: ${ids.size} linked projects, ${todo.length} to fetch`)
    await pool(todo, async (id) => {
      try {
        const { body } = await get(`/nodes/${id}/`)
        save(`nodes/${id}.json.gz`, body)
      } catch (err) {
        save(`nodes/${id}.json.gz`, { error: String(err.message).slice(0, 200) })
      }
    })
  },

  /**
   * Every preprint version's primary file and its revision history. Embedding the file in the
   * list returns 502 from OSF, so this is one call per version for the file and one for its
   * versions — the longest phase by far. Legacy preprints keep earlier manuscripts as file
   * revisions (osf.io/download/<file guid>/?revision=N), which is what the migration needs.
   */
  async files() {
    const items = []
    for (const f of readdirSync(join(OUT, 'preprints'))
      .filter((f) => f.endsWith('.json.gz'))
      .sort()) {
      for (const p of readPage(`preprints/${f}`).data) {
        const fileId = p.relationships?.primary_file?.data?.id
        if (fileId) items.push({ id: p.id, fileId })
      }
    }
    const todo = items.filter(({ id }) => !existsSync(join(OUT, `files/${id}.json.gz`)))
    log(`files: ${items.length} versions with a primary file, ${todo.length} to fetch`)
    // One call per version: the revision list carries name, size, type and dates, so the
    // file record itself (a second call each, ~19 more hours at OSF's pace) is skipped.
    await pool(todo, async ({ id, fileId }) => {
      const versions = []
      let url = `/files/${fileId}/versions/?page[size]=100`
      try {
        while (url) {
          const { body } = await get(url)
          versions.push(...body.data)
          url = body.links?.next ?? null
        }
      } catch (err) {
        // A file deleted from OSF (410) or hidden (403/404) is recorded, not fatal.
        if (!/^(403|404|410) /.test(err.message)) throw err
        save(`files/${id}.json.gz`, { fileId, versions: null, error: err.message.slice(0, 200) })
        return
      }
      save(`files/${id}.json.gz`, { fileId, versions })
    })
  },

  /**
   * View and download counts, per version. OSF answers `metrics[views]=total` and
   * `metrics[downloads]=total` on a single preprint (meta.metrics), not on lists, so this is
   * one call per version (~27 hours at OSF's pace). Counts are all-time totals for that version,
   * not rolled up across versions and with no history.
   *
   * Each run is a snapshot: `metrics/<date>.jsonl`, one line per version, appended as it goes,
   * so a stopped run resumes by skipping ids already in the file. The date is today unless
   * OSF_METRICS_SNAPSHOT names one (to resume yesterday's). Run it again after the switchover,
   * once OSF stops counting, for the final numbers; the importer reads the newest snapshot.
   * Newest versions first. Keep the default pace: on 2026-11-11, 0.6 s allowed a burst of about
   * 100 requests and then OSF throttled for minutes at a time, while 1.3 s (about 46 a minute)
   * ran for hours without a 429. About 24 hours for the 66,853 catalog versions.
   */
  async metrics() {
    const snapshot = process.env.OSF_METRICS_SNAPSHOT ?? new Date().toISOString().slice(0, 10)
    const file = join(OUT, `metrics/${snapshot}.jsonl`)
    mkdirSync(join(OUT, 'metrics'), { recursive: true })
    const have = new Set()
    if (existsSync(file)) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line) continue
        let r
        try {
          r = JSON.parse(line)
        } catch {
          continue // cut off when a run was stopped mid-write
        }
        if (!r.error) have.add(r.id)
      }
    }
    // Only versions the catalog holds (accepted or withdrawn); the provider role also lists
    // rejected and pending ones, about 7,000, which the site never shows.
    const versions = new Map()
    for (const f of readdirSync(join(OUT, 'preprints')).filter((f) => f.endsWith('.json.gz'))) {
      for (const p of readPage(`preprints/${f}`).data) {
        if (!['accepted', 'withdrawn'].includes(p.attributes.reviews_state)) continue
        versions.set(p.id, p.attributes.date_created ?? '')
      }
    }
    const todo = [...versions]
      .filter(([id]) => !have.has(id))
      .sort((a, b) => b[1].localeCompare(a[1]))
      .map(([id]) => id)
    log(`metrics: snapshot ${snapshot}, ${versions.size} versions, ${todo.length} to fetch`)
    await pool(todo, async (id) => {
      let row
      try {
        const { body } = await get(
          `/preprints/${id}/?metrics[views]=total&metrics[downloads]=total&fields[preprints]=title`,
        )
        const m = body.meta?.metrics ?? {}
        row = { id, views: m.views ?? 0, downloads: m.downloads ?? 0 }
      } catch (err) {
        // Gone or hidden versions are recorded and skipped next time; anything else is retried.
        const gone = /^(403|404|410) /.test(err.message)
        row = { id, [gone ? 'status' : 'error']: err.message.slice(0, 120) }
      }
      appendFileSync(file, JSON.stringify({ ...row, at: new Date().toISOString() }) + '\n')
    })
  },
}

const wanted = process.argv.slice(2)
const order = wanted.length ? wanted : Object.keys(PHASES)
log(
  `scrape start → ${OUT} (phases: ${order.join(', ')}; concurrency ${CONCURRENCY}${SINCE ? `; since ${SINCE}` : ''})`,
)
for (const name of order) {
  if (!PHASES[name])
    throw new Error(`unknown phase ${name}; one of ${Object.keys(PHASES).join(', ')}`)
  const t = Date.now()
  await PHASES[name]()
  log(`${name}: done in ${Math.round((Date.now() - t) / 1000)} s`)
}
log('scrape finished')
