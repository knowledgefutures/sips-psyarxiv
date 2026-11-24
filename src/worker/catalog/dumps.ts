/**
 * Bulk data: the whole public catalog as gzipped JSON Lines, one file per first-posted year,
 * in the file store under `dumps/`. For metascientists who want everything rather than pages of an API
 * (crum Q10). Rebuilt by an admin (Staff → Bulk data) after an import; each year is its own
 * request so no single Worker invocation holds more than a year of records.
 */
import type { WorkerEnv } from '../env'
import { files } from '../storage'
import { search } from './search'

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

/** Build one year's dump: every published and withdrawn preprint first posted that year. */
export async function buildDump(env: WorkerEnv, year: number, baseUrl: string): Promise<DumpFile> {
  const lines: string[] = []
  for (let page = 1; ; page++) {
    const r = await search(env, {
      yearFrom: year,
      yearTo: year,
      state: 'all',
      sort: 'oldest',
      page,
      perPage: 1000,
    })
    for (const row of r.results) {
      lines.push(JSON.stringify({ ...row, snippet: undefined, url: `${baseUrl}${row.url}` }))
    }
    if (page * 1000 >= r.total) break
  }
  const body = new Blob([lines.join('\n') + '\n'])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const gz = await new Response(body).arrayBuffer()
  const name = `psyarxiv-${year}.jsonl.gz`
  const builtAt = new Date().toISOString()
  await files(env).put(DUMP_PREFIX + name, gz, {
    contentType: 'application/gzip',
    metadata: { year: String(year), records: String(lines.length), 'built-at': builtAt },
  })
  // Years are rebuilt one request at a time (Staff → Bulk data), so this read-and-write races
  // with nothing but a second admin rebuilding the same moment.
  const manifest = await readManifest(env)
  manifest[name] = { records: lines.length, builtAt }
  await files(env).put(MANIFEST_KEY, JSON.stringify(manifest), { contentType: 'application/json' })
  return {
    name,
    year,
    size: gz.byteLength,
    records: lines.length,
    builtAt,
    url: `/api/v1/dumps/${name}`,
  }
}
