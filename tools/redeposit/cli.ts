/**
 * The redeposit of PsyArXiv's OSF-era DOIs, run by hand from a laptop. It reads local copies of
 * PsyArXiv's and Doily's production databases, never the databases themselves, and sends through
 * Doily's project API with PsyArXiv's own key. Rules in plan.ts; sending in send.ts.
 *
 *   pnpm redeposit plan --psyarxiv px.db --doily doily.db --out <dir>
 *       Every record built and compared with Doily's copy; nothing is sent. Writes
 *       <dir>/plan.jsonl.gz (every DOI: sent, held or skipped, with the record and the diff),
 *       <dir>/summary.md, <dir>/held.csv, <dir>/flags.csv and <dir>/version-dois.csv.
 *
 *   KF_DOILY_URL=… pnpm redeposit send --out <dir> --limit 9000 [--ordinary] [--dois list.txt]
 *       Sends up to --limit records from the plan that have not been sent, writing each outcome
 *       to <dir>/sent.jsonl. --ordinary sends only records with nothing to look at (the test
 *       batch); --dois only those listed; --retry a list of failed ones to send again. Refuses a
 *       plan whose PsyArXiv export is older than --max-age-hours (36): export and plan again first. Each DOI is looked
 *       up first; one PsyArXiv sent through Doily since the export is listed in
 *       <dir>/changed-since-export.txt, not sent (send.ts).
 *
 *   KF_DOILY_URL=… pnpm redeposit status --out <dir>
 *       Asks Doily about what is still queued; writes <dir>/failures.csv.
 *
 * The local copies, made by whoever has production access (an export blocks the database while
 * it runs, so at a quiet hour):
 *
 *   npx wrangler@latest d1 export kf-sips-psyarxiv--db --remote --compatibility sqlite3_cli_only \
 *     --table preprints --table preprint_versions --table version_authors \
 *     --table preprint_authors --table people --table users --table licenses \
 *     --table version_dois --output px.sql && sqlite3 px.db < px.sql
 *   npx wrangler@latest d1 export kf-doily--db --remote --table deposit --output doily.sql \
 *     && sqlite3 doily.db < doily.sql
 */
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { createGunzip, createGzip } from 'node:zlib'

import { doily } from '@knowledgefutures/sdk/doily'

import { d1FromSqlite } from '~/test/d1-sqlite'
import { checkRegistrations } from '~/worker/dois/osf-unregistered'

import {
  journalDoi,
  plan,
  type DoilyRecord,
  type HoldReason,
  type PlanItem,
  type PlanResult,
} from './plan'
import { checkSent, latest, sendItems, toSend, type DoilyApi, type SentEntry } from './send'
import { summarize } from './summary'

const HOLDS = new URL('./holds/', import.meta.url)

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    psyarxiv: { type: 'string' },
    doily: { type: 'string' },
    out: { type: 'string' },
    'app-url': { type: 'string', default: 'https://www.psyarxiv.org' },
    prefix: { type: 'string', default: '10.31234' },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    ordinary: { type: 'boolean', default: false },
    dois: { type: 'string' },
    retry: { type: 'string' },
    'max-age-hours': { type: 'string', default: '36' },
  },
})

const command = positionals[0]
const out = values.out
if (!out || !['plan', 'send', 'status'].includes(command ?? '')) {
  console.error('usage: pnpm redeposit plan|send|status --out <dir> (see tools/redeposit/cli.ts)')
  process.exit(2)
}
mkdirSync(out, { recursive: true })

if (command === 'plan') await runPlan()
else if (command === 'send') await runSend()
else await runStatus()

async function runPlan() {
  if (!values.psyarxiv || !values.doily) throw new Error('plan needs --psyarxiv and --doily')
  // The copies' times before this run writes indexes into one (which moves its mtime).
  const copied = {
    psyarxiv: statSync(values.psyarxiv).mtime,
    doily: statSync(values.doily).mtime,
  }
  addIndexes(values.psyarxiv)
  const px = new DatabaseSync(values.psyarxiv, { readOnly: true })
  // A deposit changed after either copy is held at send time (send.ts), so Doily's copy can be older.
  const exportedAt = Math.min(newestIn(px), newestDeposit(values.doily))
  const deposits = readDoily(values.doily, values.prefix!)
  const holds = new Map<string, HoldReason>()
  for (const doi of listFile(new URL('crossref-move.txt', HOLDS))) holds.set(doi, 'crossref_move')
  for (const doi of listFile(new URL('never-send.txt', HOLDS))) holds.set(doi, 'never_send')
  const missing = await missingJournals(px, deposits)
  const result = await plan({
    db: d1FromSqlite(px),
    deposits,
    holds,
    appUrl: values['app-url']!,
    prefix: values.prefix!,
    missing,
  })
  // A DOI this tool sent is ours at doi.org, not someone else's.
  const ours = new Set(readSent().map((e) => e.doi))
  const fresh = result.items.filter((i) => i.changes.includes('new_doi') && !ours.has(i.doi))
  const checked = await checkRegistrations(fresh.map((i) => ({ doi: i.doi })))
  const known = new Set(checked.filter((c) => c.registration === 'registered').map((c) => c.doi))
  for (const i of fresh.filter((f) => known.has(f.doi))) {
    Object.assign(i, { outcome: 'hold', reason: 'already_registered', changes: [] })
    delete i.input
    delete i.diff
  }
  await writeJsonlGz(join(out!, 'plan.jsonl.gz'), result.items)
  writeFileSync(
    join(out!, 'plan.json'),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        psyarxiv: {
          file: values.psyarxiv,
          modified: copied.psyarxiv,
          exportedAt: new Date(exportedAt).toISOString(),
        },
        doily: { file: values.doily, modified: copied.doily },
        appUrl: values['app-url'],
        prefix: values.prefix,
      },
      null,
      2,
    ),
  )
  writeOutputs(result)
  console.log(readFileSync(join(out!, 'summary.md'), 'utf8'))
}

async function runSend() {
  const limit = Number(values.limit)
  if (!Number.isInteger(limit) || limit < 1) throw new Error('send needs --limit, a whole number')
  const meta = JSON.parse(readFileSync(join(out!, 'plan.json'), 'utf8')) as {
    createdAt: string
    psyarxiv: { modified: string; exportedAt?: string }
    doily: { modified: string }
  }
  if (!meta.psyarxiv.exportedAt) throw new Error("This plan predates send's checks: plan again.")
  // As old as the PsyArXiv export: Doily changes since its copy are held per record.
  const made = Math.min(Date.parse(meta.createdAt), Date.parse(meta.psyarxiv.modified))
  const age = (Date.now() - made) / 3_600_000
  if (age > Number(values['max-age-hours'])) {
    throw new Error(
      `The plan is ${Math.round(age)} hours old: export both databases and plan again.`,
    )
  }
  const lock = join(out!, 'send.lock')
  if (existsSync(lock)) throw new Error(`${lock} exists: another send is running, or one died.`)
  writeFileSync(lock, String(process.pid))
  try {
    const items = await readJsonlGz<PlanItem>(join(out!, 'plan.jsonl.gz'))
    const sent = latest(readSent())
    const queue = toSend(items, sent, {
      ...(values.dois ? { only: new Set(listFile(values.dois)) } : {}),
      ...(values.retry
        ? { retry: new Set(listFile(values.retry)), only: new Set(listFile(values.retry)) }
        : {}),
      ordinary: values.ordinary!,
    })
    console.log(`${queue.length} to send; sending up to ${limit}.`)
    const r = await sendItems(api(), queue, {
      limit,
      concurrency: Number(values.concurrency),
      record: appendSent,
      exportedAt: Date.parse(meta.psyarxiv.exportedAt),
      sent,
    })
    console.log(`Sent ${r.sent}, refused ${r.failed}.${r.stopped ? ` Stopped: ${r.stopped}` : ''}`)
    // This run's, rewritten every run, empty when nothing was held.
    const file = join(out!, 'changed-since-export.txt')
    writeFileSync(file, r.changed.length ? r.changed.join('\n') + '\n' : '')
    if (r.changed.length) {
      console.log(
        `${r.changed.length} not sent: changed in Doily since the export (${file}). Export and plan again for them.`,
      )
    }
    if (r.stopped) process.exitCode = 1
  } finally {
    rmSync(lock, { force: true })
  }
}

async function runStatus() {
  const sent = latest(readSent())
  const r = await checkSent(api(), sent, { record: appendSent })
  const now = latest(readSent())
  const counts = { queued: 0, registered: 0, failed: 0 }
  for (const e of now.values()) counts[e.status]++
  const failures = [...now.values()].filter((e) => e.status === 'failed')
  writeFileSync(
    join(out!, 'failures.csv'),
    [
      'doi,at,code,error',
      ...failures.map((e) => csv([e.doi, e.at, e.code ?? '', e.error ?? ''])),
    ].join('\n') + '\n',
  )
  console.log(`Asked Doily about ${r.asked}.`)
  console.log(
    `Sent so far: ${now.size}: ${counts.registered} registered, ${counts.queued} queued, ${counts.failed} failed (failures.csv).`,
  )
}

function api(): DoilyApi {
  const url = process.env.KF_DOILY_URL
  if (!url) throw new Error('KF_DOILY_URL is not set: production PsyArXiv’s, from the KF Console.')
  const client = doily({ env: url, prefixes: [values.prefix!] })
  return {
    createDeposit: (kind, input) => client.createDeposit(kind, input as never) as never,
    submitDeposit: (id) => client.submitDeposit(id) as never,
    getDeposit: (id) => client.getDeposit(id) as never,
    findDeposit: (doi) => client.findDeposit(doi as never) as never,
  }
}

/** The newest change in the Doily copy, in ms. */
function newestDeposit(file: string): number {
  const db = new DatabaseSync(file, { readOnly: true })
  const row = db.prepare('SELECT max(updated_at) AS t FROM deposit').get() as { t: number | null }
  db.close()
  if (!row.t) throw new Error('The Doily copy has no deposits to date its export by.')
  return row.t
}

/**
 * The newest moment the PsyArXiv copy records (a sign-in, a preprint changed, a DOI step), in ms:
 * no later than its export, whatever the file's dates say, so a deposit changed after it may be
 * PsyArXiv's own and is held (send.ts).
 */
function newestIn(px: DatabaseSync): number {
  const row = px
    .prepare(
      `SELECT max(t) AS t FROM (
         SELECT max(last_seen_at) AS t FROM users
         UNION ALL SELECT max(modified_at) FROM preprints
         UNION ALL SELECT max(changed_at) FROM version_dois
         UNION ALL SELECT max(sent_at) FROM version_dois
         UNION ALL SELECT max(registered_at) FROM version_dois)`,
    )
    .get() as { t: string | null }
  if (!row.t) throw new Error('The PsyArXiv copy has no timestamps to date its export by.')
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(row.t) ? row.t : `${row.t.replace(' ', 'T')}Z`)
  if (Number.isNaN(t)) throw new Error(`Cannot read the copy's newest time: ${row.t}`)
  return t
}

/** Doily's live deposits under the prefix, from a local copy of its `deposit` table. */
function readDoily(file: string, prefix: string): DoilyRecord[] {
  const db = new DatabaseSync(file, { readOnly: true })
  const rows = db
    .prepare(
      `SELECT id, doi, url, status, input, unmapped,
         (status = 'registered' OR imported_at IS NOT NULL OR first_registered_at IS NOT NULL) AS registered
       FROM deposit WHERE mode = 'live' AND doi LIKE ?`,
    )
    .all(`${prefix.toLowerCase()}/%`) as {
    id: string
    doi: string
    url: string
    input: string
    unmapped: string | null
    registered: number
  }[]
  return rows.map((r) => ({
    depositId: r.id,
    doi: r.doi.toLowerCase(),
    url: r.url,
    input: JSON.parse(r.input) as Record<string, unknown>,
    registered: !!r.registered,
    unmapped: r.unmapped ? (JSON.parse(r.unmapped) as string[]) : [],
  }))
}

function writeOutputs(result: PlanResult) {
  writeFileSync(join(out!, 'summary.md'), summarize(result))
  const held = result.items.filter((i) => i.outcome === 'hold')
  writeFileSync(
    join(out!, 'held.csv'),
    [
      'doi,reason,detail,preprint,role',
      ...held.map((i) =>
        csv([i.doi, i.reason ?? '', i.detail ?? '', i.preprintId ?? '', i.role ?? '']),
      ),
    ].join('\n') + '\n',
  )
  const flagged = result.items.filter((i) => i.outcome === 'send' && i.flags.length)
  writeFileSync(
    join(out!, 'flags.csv'),
    [
      'doi,flags,preprint,role',
      ...flagged.map((i) => csv([i.doi, i.flags.join(' '), i.preprintId ?? '', i.role ?? ''])),
    ].join('\n') + '\n',
  )
  writeFileSync(
    join(out!, 'version-dois.csv'),
    [
      'doi,shows,preprint,version,state,version_id',
      ...result.versionDoiFixes.map((f) =>
        csv([f.doi, f.shows ?? '', f.preprintId, String(f.version), f.state, f.versionId]),
      ),
    ].join('\n') + '\n',
  )
  writeFileSync(join(out!, 'version-dois.sql'), versionDoiSql(result))
}

/**
 * The version pages' fix as a migration: each version shows the `_v<n>` DOI Crossref holds for
 * it, only where it still shows what the export had, so a page changed since is left alone.
 */
function versionDoiSql(result: PlanResult): string {
  const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`)
  const head = [
    `-- ${result.versionDoiFixes.length} OSF-era versions whose page showed the preprint's plain DOI (or none)`,
    "-- where Crossref has the version's own _v<n> DOI: they show their own. Made by",
    '-- `pnpm redeposit plan` (tools/redeposit), from production as exported for it.',
  ].join('\n')
  const updates = result.versionDoiFixes.map(
    (f) =>
      `UPDATE preprint_versions SET doi = ${q(f.doi)}, updated_at = datetime('now') WHERE preprint_id = ${q(f.preprintId)} AND version = ${f.version} AND doi IS ${q(f.shows)};`,
  )
  return `${head}\n${updates.join('\n--> statement-breakpoint\n')}\n`
}

function readSent(): SentEntry[] {
  const file = join(out!, 'sent.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SentEntry)
}

function appendSent(e: SentEntry) {
  appendFileSync(join(out!, 'sent.jsonl'), JSON.stringify(e) + '\n')
}

function listFile(file: string | URL): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((l) =>
      l
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//, ''),
    )
    .filter((l) => l && !l.startsWith('#'))
}

function csv(fields: string[]): string {
  return fields.map((f) => (/[",\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(',')
}

async function writeJsonlGz(file: string, rows: unknown[]) {
  const gz = createGzip()
  const done = new Promise<void>((resolve, reject) => {
    const sink = createWriteStream(file)
    sink.on('finish', resolve).on('error', reject)
    gz.pipe(sink)
  })
  for (const r of rows) {
    if (!gz.write(JSON.stringify(r) + '\n')) await new Promise((r2) => gz.once('drain', r2))
  }
  gz.end()
  await done
}

/** Split on newlines only: readline also breaks at U+2028, which abstracts hold. */
async function readJsonlGz<T>(file: string): Promise<T[]> {
  const out: T[] = []
  let rest = ''
  for await (const chunk of createReadStream(file).pipe(createGunzip()).setEncoding('utf8')) {
    const lines = (rest + (chunk as string)).split('\n')
    rest = lines.pop()!
    for (const line of lines) if (line) out.push(JSON.parse(line) as T)
  }
  if (rest) out.push(JSON.parse(rest) as T)
  return out
}

/** `wrangler d1 export` leaves out indexes; without the app's own, planning scans tables. */
function addIndexes(file: string) {
  const db = new DatabaseSync(file)
  const dir = new URL('../../src/db/migrations/', import.meta.url)
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
    for (const m of readFileSync(new URL(name, dir), 'utf8').matchAll(
      /CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?([^;]+?)(;|-->|$)/gim,
    )) {
      try {
        db.exec(`CREATE ${m[1] ?? ''}INDEX IF NOT EXISTS ${m[3]}`)
      } catch {
        // a table the export left out, or an index a later migration replaced
      }
    }
  }
  db.close()
}

/**
 * Journal DOIs on OSF-era preprints that doi.org doesn't know, which Crossref refuses as a link.
 * doi.org's answers are kept in <out>/doi-org.json, so a later plan asks only about the rest.
 */
async function missingJournals(px: DatabaseSync, deposits: DoilyRecord[]): Promise<Set<string>> {
  const cacheFile = join(out!, 'doi-org.json')
  const cache: Record<string, string> = existsSync(cacheFile)
    ? (JSON.parse(readFileSync(cacheFile, 'utf8')) as Record<string, string>)
    : {}
  const rows = px
    .prepare(
      `SELECT id, publication_doi AS doi FROM preprints
       WHERE source = 'osf' AND publication_doi IS NOT NULL AND publication_doi != ''`,
    )
    .all() as { id: string; doi: string }[]
  const byDoi = new Map<string, string[]>()
  for (const r of rows) {
    const doi = journalDoi(r.doi)
    if (doi) byDoi.set(doi, [...(byDoi.get(doi) ?? []), r.id])
  }
  // Links Crossref's records already carry, other than between versions, too.
  for (const d of deposits) {
    for (const r of (d.input.relations as { relationshipType?: string; identifier?: string }[]) ??
      []) {
      if (r.relationshipType === 'isVersionOf' || r.relationshipType === 'hasVersion') continue
      const doi = journalDoi(r.identifier ?? null)
      if (doi && !byDoi.has(doi)) byDoi.set(doi, [`(kept on ${d.doi})`])
    }
  }
  const ask = [...byDoi.keys()].filter((d) => cache[d] !== 'registered')
  for (const c of await checkRegistrations(ask.map((doi) => ({ doi }))))
    cache[c.doi] = c.registration
  writeFileSync(cacheFile, JSON.stringify(cache))
  const missing = new Set([...byDoi.keys()].filter((d) => cache[d] === 'unregistered'))
  writeFileSync(
    join(out!, 'journal-missing.csv'),
    [
      'preprint,publication_doi',
      ...[...missing].flatMap((d) => byDoi.get(d)!.map((id) => `${id},${d}`)),
    ].join('\n') + '\n',
  )
  return missing
}
