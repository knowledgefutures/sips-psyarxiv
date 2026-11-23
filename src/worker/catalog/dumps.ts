/**
 * Bulk data: the whole public catalog as gzipped JSON Lines, one file per first-posted year,
 * in R2 under `dumps/`. For metascientists who want everything rather than pages of an API
 * (crum Q10). Rebuilt by an admin (Staff → Bulk data) after an import; each year is its own
 * request so no single Worker invocation holds more than a year of records.
 */
import type { WorkerEnv } from '../env'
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
 * Dumps built outside the Worker (tools/import/dumps.mjs, uploaded with wrangler, which can't
 * set custom metadata) carry their counts in `dumps/manifest.json` instead.
 */
type Manifest = Record<string, { records: number; builtAt: string }>

export async function listDumps(env: WorkerEnv): Promise<DumpFile[]> {
  const [list, manifestObj] = await Promise.all([
    env.FILES.list({ prefix: DUMP_PREFIX, include: ['customMetadata'] }),
    env.FILES.get(`${DUMP_PREFIX}manifest.json`),
  ])
  let manifest: Manifest = {}
  try {
    manifest = manifestObj ? ((await manifestObj.json()) as Manifest) : {}
  } catch {
    manifest = {}
  }
  return list.objects
    .filter((o) => o.key.endsWith('.jsonl.gz'))
    .map((o) => {
      const name = o.key.slice(DUMP_PREFIX.length)
      const m = manifest[name]
      return {
        name,
        year: Number(o.customMetadata?.year ?? name.match(/(\d{4})/)?.[1] ?? 0),
        size: o.size,
        records: Number(o.customMetadata?.records ?? m?.records ?? 0),
        builtAt: o.customMetadata?.builtAt ?? m?.builtAt ?? o.uploaded.toISOString(),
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
  await env.FILES.put(DUMP_PREFIX + name, gz, {
    httpMetadata: { contentType: 'application/gzip' },
    customMetadata: { year: String(year), records: String(lines.length), builtAt },
  })
  return {
    name,
    year,
    size: gz.byteLength,
    records: lines.length,
    builtAt,
    url: `/api/v1/dumps/${name}`,
  }
}
