import type { PreprintState } from '~/db/schema'
/**
 * Bulk data: the whole public catalog as gzipped JSON Lines, one file per first-posted year,
 * in the file store under `dumps/`. For metascientists who want everything rather than pages of an API
 * (crum Q10). Rebuilt by an admin (Staff → Bulk data) after an import; each year is its own
 * request, written through gzip a page at a time (`buildDump`).
 *
 * Each line is a preprint as search lists it (its latest version), with `versions`: every
 * public version's title, abstract, DOI, date and state, and its own metadata (`metadata`,
 * null for an imported version without a record of its own).
 */
import { displayTitle } from '~/shared/withdrawal'

import type { WorkerEnv } from '../env'
import { files } from '../storage'
import { loadVersionMetadata, search, type VersionMetadata } from './search'

export const DUMP_PREFIX = 'dumps/'

export interface DumpFile {
  name: string
  year: number
  size: number
  records: number
  builtAt: string
  url: string
}

/**
 * Each dump's record count and build time, in `dumps/manifest.json`: the store's listing carries
 * no object metadata, so this file is what the list reads.
 */
type Manifest = Record<string, { records: number; builtAt: string }>

const MANIFEST_KEY = `${DUMP_PREFIX}manifest.json`

async function readManifest(env: WorkerEnv): Promise<Manifest> {
  const obj = await files(env).get(MANIFEST_KEY)
  if (!obj) return {}
  try {
    return JSON.parse(await obj.text()) as Manifest
  } catch {
    return {}
  }
}

export async function listDumps(env: WorkerEnv): Promise<DumpFile[]> {
  const [list, manifest] = await Promise.all([
    files(env).list({ prefix: DUMP_PREFIX }),
    readManifest(env),
  ])
  return list.objects
    .filter((o) => o.key.endsWith('.jsonl.gz'))
    .map((o) => {
      const name = o.key.slice(DUMP_PREFIX.length)
      const m = manifest[name]
      return {
        name,
        year: Number(name.match(/(\d{4})/)?.[1] ?? 0),
        size: o.size,
        records: m?.records ?? 0,
        builtAt: m?.builtAt ?? o.uploaded.toISOString(),
        url: `/api/v1/dumps/${name}`,
      }
    })
    .sort((a, b) => a.year - b.year)
}

/** The years that have preprints, for the admin's "rebuild" loop. */
export async function dumpYears(env: WorkerEnv): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT CAST(substr(first_posted_at, 1, 4) AS INTEGER) AS y FROM preprints
     WHERE first_posted_at IS NOT NULL ORDER BY y`,
  ).all<{ y: number }>()
  return results.map((r) => r.y)
}

/** Records written to the gzip stream at a time: a few megabytes of text at most. */
const DUMP_CHUNK = 200

/**
 * Build one year's dump: every published and withdrawn preprint first posted that year. Each
 * page of records goes through gzip as it is read, so the year is only ever held compressed: as
 * text, a year with every version's own metadata is more than a Worker's memory.
 */
export async function buildDump(env: WorkerEnv, year: number, baseUrl: string): Promise<DumpFile> {
  const gzip = new CompressionStream('gzip')
  const compressed = new Response(gzip.readable).arrayBuffer()
  // A failed build is thrown from the loop below; this copy of the failure is not the one read.
  compressed.catch(() => {})
  const writer = gzip.writable.getWriter()
  const encoder = new TextEncoder()
  let records = 0
  try {
    for (let page = 1; ; page++) {
      const r = await search(env, {
        yearFrom: year,
        yearTo: year,
        state: 'all',
        sort: 'oldest',
        page,
        perPage: 1000,
      })
      const versions = await dumpVersions(
        env,
        r.results.map((row) => row.id),
        baseUrl,
      )
      for (let i = 0; i < r.results.length; i += DUMP_CHUNK) {
        let text = ''
        for (const row of r.results.slice(i, i + DUMP_CHUNK)) {
          text += `${JSON.stringify({
            ...row,
            snippet: undefined,
            url: `${baseUrl}${row.url}`,
            versions: versions.get(row.id) ?? [],
          })}\n`
        }
        await writer.write(encoder.encode(text))
      }
      records += r.results.length
      if (page * 1000 >= r.total) break
    }
    await writer.close()
  } catch (err) {
    await writer.abort(err).catch(() => {})
    throw err
  }
  const gz = await compressed
  const name = `psyarxiv-${year}.jsonl.gz`
  const builtAt = new Date().toISOString()
  await files(env).put(DUMP_PREFIX + name, gz, {
    contentType: 'application/gzip',
    metadata: { year: String(year), records: String(records), 'built-at': builtAt },
  })
  // Years are rebuilt one request at a time (Staff → Bulk data), so this read-and-write races
  // with nothing but a second admin rebuilding the same moment.
  const manifest = await readManifest(env)
  manifest[name] = { records, builtAt }
  await files(env).put(MANIFEST_KEY, JSON.stringify(manifest), { contentType: 'application/json' })
  return {
    name,
    year,
    size: gz.byteLength,
    records,
    builtAt,
    url: `/api/v1/dumps/${name}`,
  }
}

export interface DumpVersion {
  version: number
  title: string
  abstract: string | null
  doi: string | null
  postedAt: string | null
  state: PreprintState
  withdrawnAt: string | null
  url: string
  metadata: VersionMetadata | null
}

/** Every public version of a page of preprints, oldest first, with each one's own metadata. */
export async function dumpVersions(
  env: WorkerEnv,
  preprintIds: string[],
  baseUrl: string,
): Promise<Map<string, DumpVersion[]>> {
  const out = new Map<string, DumpVersion[]>()
  if (!preprintIds.length) return out
  const { results } = await env.DB.prepare(
    `SELECT v.preprint_id, v.version, v.title,
       CASE WHEN v.abstract IS NULL AND v.version = p.current_version THEN p.abstract
            ELSE v.abstract END AS abstract,
       v.doi, v.posted_at, v.state, v.withdrawn_at, v.id
     FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
     WHERE v.preprint_id IN (SELECT value FROM json_each(?)) AND v.state != 'removed'
     ORDER BY v.preprint_id, v.version`,
  )
    .bind(JSON.stringify(preprintIds))
    .all<{
      preprint_id: string
      version: number
      title: string
      abstract: string | null
      doi: string | null
      posted_at: string | null
      state: PreprintState
      withdrawn_at: string | null
      id: string
    }>()
  const metadata = await loadVersionMetadata(
    env.DB,
    results.map((v) => v.id),
  )
  for (const v of results) {
    const list = out.get(v.preprint_id) ?? []
    list.push({
      version: v.version,
      title: displayTitle(v.title, v.state),
      abstract: v.abstract,
      doi: v.doi,
      postedAt: v.posted_at,
      state: v.state,
      withdrawnAt: v.withdrawn_at,
      url: `${baseUrl}/preprint/${v.preprint_id}/v${v.version}`,
      metadata: metadata.get(v.id) ?? null,
    })
    out.set(v.preprint_id, list)
  }
  return out
}
