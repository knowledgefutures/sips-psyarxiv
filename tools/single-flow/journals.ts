/**
 * Journal DOIs of OSF-era preprints that Crossref would refuse (planning:
 * sips/psyarxiv/doi-single-flow.md). Each record names the preprint's journal article
 * (`isPreprintOf`), and Crossref refuses a record that names a DOI doi.org doesn't know, so
 * before the OSF-era DOIs are sent from the site, each journal DOI Crossref's records don't
 * already carry is checked at doi.org and, if unknown, corrected:
 *
 *  - by a mechanical fix that doi.org then knows: a trailing period or bracket, a URL tail
 *    (`?scroll=top`, `/full`), a letter or an Elsevier PII run on after the number, `osf/io`;
 *  - else by Crossref's search for the preprint's title, taken only when the article's title is
 *    the same (case, accents and punctuation aside) and its DOI has the stored one's prefix.
 *
 * What neither fixes is listed; the import holds those preprints' DOIs (`hold = 'journal_doi'`)
 * until staff correct the journal DOI, which releases them (routes/submissions.ts).
 *
 *   node --import ./tools/redeposit/register.mjs tools/single-flow/journals.ts \
 *     --psyarxiv px.db --doily doily.db --out <dir>
 *
 * Asks doi.org and api.crossref.org (public, no key). Writes <dir>/journal-fixes.sql (each fix
 * conditional on the stored value, with an event) and <dir>/journal-unfixed.csv.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

import { journalDoi, type Json } from '../redeposit/plan'
import { readDeposits } from './import'
import { fold } from './rules'

const UA = { 'User-Agent': 'psyarxiv-journal-check (https://www.psyarxiv.org)' }

/** Whether doi.org knows the DOI: true, false, or null when it could not be asked. */
export async function known(doi: string): Promise<boolean | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // Every character escaped but the slashes: doi.org would read `?scroll=top` as a query.
      const path = doi.split('/').map(encodeURIComponent).join('/')
      const res = await fetch(`https://doi.org/api/handles/${path}`, { headers: UA })
      const body = (await res.json()) as { responseCode?: number }
      if (body.responseCode === 1) return true
      if (body.responseCode === 100) return false
    } catch {
      // Asked again.
    }
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
  }
  return null
}

/** Not a journal article at all: a PsyArXiv DOI (the preprint's own) or a placeholder. */
export function placeholder(doi: string): boolean {
  return /^10\.31234\//.test(doi) || /^10\.0000\//.test(doi) || /^10\.7777\/7+$/.test(doi)
}

/**
 * The corrections that only remove what can't be part of a DOI (punctuation after it, a URL's
 * query or `/full`, `osf/io`): taken on doi.org's word. Others (a number or letter cut off) need
 * the article's title to agree too.
 */
export function safeCandidates(doi: string): Set<string> {
  const bare = doi.replace(/[.,;:)\]]+$/, '').toLowerCase()
  return new Set([
    bare,
    bare.split('?')[0]!,
    bare.replace(/\/(full|abstract|pdf|epdf|html)$/i, ''),
    bare.replace(/^10\.31234\/osf\/io\//, '10.31234/osf.io/'),
  ])
}

/** Words two titles share, over the words of either (case, accents and punctuation aside). */
export function titleOverlap(a: string, b: string): number {
  const wa = new Set(
    fold(a)
      .split(' ')
      .filter((w) => w.length > 2),
  )
  const wb = new Set(
    fold(b)
      .split(' ')
      .filter((w) => w.length > 2),
  )
  const shared = [...wa].filter((w) => wb.has(w)).length
  return shared / Math.max(1, new Set([...wa, ...wb]).size)
}

/** The title Crossref has for a DOI, if any. */
async function titleOf(doi: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://api.crossref.org/works/${doi.split('/').map(encodeURIComponent).join('/')}`,
      {
        headers: UA,
      },
    )
    if (!res.ok) return null
    const t = ((await res.json()) as { message: { title?: string[] } }).message.title?.[0]
    return t ?? null
  } catch {
    return null
  }
}

/** Mechanical corrections of a DOI, most likely first. */
export function candidates(doi: string): string[] {
  const out = new Set<string>()
  const add = (d: string) => {
    const v = d.trim().toLowerCase()
    if (v && v !== doi && /^10\.\d{4,9}\/\S+$/.test(v)) out.add(v)
  }
  const bare = doi.replace(/[.,;:)\]]+$/, '')
  add(bare)
  add(bare.split('?')[0]!)
  add(bare.replace(/\/(full|abstract|pdf|epdf|html)$/i, ''))
  add(bare.replace(/\/\d+$/, ''))
  add(bare.replace(/(\d)[a-z]$/i, '$1'))
  add(bare.replace(/(\d)s\d{4}[\dx]{8,}$/i, '$1'))
  add(bare.replace(/^10\.31234\/osf\/io\//, '10.31234/osf.io/'))
  return [...out]
}

/** Crossref's article for the preprint's title under the same DOI prefix, if exactly one. */
export async function byTitle(title: string, prefix: string): Promise<string | null> {
  const url = `https://api.crossref.org/works?rows=5&select=DOI,title,type&query.bibliographic=${encodeURIComponent(title)}`
  try {
    const res = await fetch(url, { headers: UA })
    if (!res.ok) return null
    const items = ((await res.json()) as { message: { items: Json[] } }).message.items
    const same = items.filter(
      (i) =>
        String(i.DOI).toLowerCase().startsWith(`${prefix}/`) &&
        !String(i.DOI).toLowerCase().startsWith('10.31234/') &&
        ((i.title as string[] | undefined) ?? []).some((t) => fold(t) === fold(title)),
    )
    return same.length === 1 ? String(same[0]!.DOI).toLowerCase() : null
  } catch {
    return null
  }
}

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`)

if (import.meta.main) {
  const { values } = parseArgs({
    options: { psyarxiv: { type: 'string' }, doily: { type: 'string' }, out: { type: 'string' } },
  })
  if (!values.psyarxiv || !values.doily || !values.out) {
    console.error('usage: journals.ts --psyarxiv px.db --doily doily.db --out <dir>')
    process.exit(1)
  }
  mkdirSync(values.out, { recursive: true })
  const px = new DatabaseSync(values.psyarxiv, { readOnly: true })
  // The journal DOIs Crossref's records of each preprint already carry.
  const atCrossref = new Map<string, Set<string>>()
  for (const d of readDeposits(new DatabaseSync(values.doily, { readOnly: true }))) {
    const id = /osf\.io\/([a-z0-9]+)/.exec(d.doi)?.[1]
    if (!id) continue
    const set = atCrossref.get(id) ?? new Set()
    for (const r of (d.input.relations as Json[] | undefined) ?? [])
      if (r.relationshipType === 'isPreprintOf') set.add(String(r.identifier).toLowerCase())
    atCrossref.set(id, set)
  }
  const preprints = px
    .prepare(
      `SELECT id, title, publication_doi FROM preprints
       WHERE source = 'osf' AND publication_doi IS NOT NULL AND purged_at IS NULL`,
    )
    .all() as { id: string; title: string; publication_doi: string }[]

  const fixes: { id: string; from: string; to: string; how: string }[] = []
  const unfixed: { id: string; doi: string; title: string }[] = []
  const cleared: { id: string; from: string }[] = []
  const counts: Record<string, number> = {}
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1)
  for (const p of preprints) {
    const doi = journalDoi(p.publication_doi)
    if (doi && atCrossref.get(p.id.toLowerCase())?.has(doi)) {
      bump('at_crossref')
      continue
    }
    const checked = doi ? await known(doi) : false
    if (checked) {
      bump('known')
      continue
    }
    if (checked === null) {
      // doi.org didn't answer: held rather than assumed fine.
      bump('unchecked')
      unfixed.push({ id: p.id, doi: p.publication_doi, title: p.title })
      continue
    }
    const stored = doi ?? p.publication_doi.trim().toLowerCase()
    if (placeholder(stored.replace(/^10\.31234\/osf\/io\//, '10.31234/osf.io/'))) {
      bump('cleared')
      cleared.push({ id: p.id, from: p.publication_doi })
      continue
    }
    let to: string | null = null
    let how = ''
    const safe = safeCandidates(stored)
    for (const c of candidates(stored)) {
      if (!(await known(c))) continue
      if (!safe.has(c)) {
        // A cut-off number or letter: only when the article's title is close to the preprint's.
        const t = await titleOf(c)
        if (!t || titleOverlap(t, p.title) < 0.5) continue
      }
      to = c
      how = 'mechanical'
      break
    }
    if (!to) {
      const prefix = /^(10\.\d{4,9})\//.exec(doi ?? p.publication_doi)?.[1]
      const found = prefix ? await byTitle(p.title, prefix) : null
      if (found && (await known(found))) {
        to = found
        how = 'title'
      }
    }
    if (to) {
      bump(`fixed_${how}`)
      fixes.push({ id: p.id, from: p.publication_doi, to, how })
    } else {
      bump('unfixed')
      unfixed.push({ id: p.id, doi: p.publication_doi, title: p.title })
    }
  }
  // The event first, while the stored value is still the old one, then the change: run again (or
  // after staff changed it), neither happens.
  const sql = fixes.flatMap((f) => [
    `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data) SELECT lower(hex(randomblob(16))), 'preprint', ${q(f.id)}, NULL, 'publication_doi_changed', ${q(JSON.stringify({ from: f.from, to: f.to, why: `fixed for Crossref (${f.how})` }))} WHERE EXISTS (SELECT 1 FROM preprints WHERE id = ${q(f.id)} AND publication_doi = ${q(f.from)});`,
    `UPDATE preprints SET publication_doi = ${q(f.to)}, updated_at = datetime('now') WHERE id = ${q(f.id)} AND publication_doi = ${q(f.from)};`,
  ])
  // A placeholder or the preprint's own DOI: no journal article, so none.
  for (const c of cleared) {
    sql.push(
      `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data) SELECT lower(hex(randomblob(16))), 'preprint', ${q(c.id)}, NULL, 'publication_doi_changed', ${q(JSON.stringify({ from: c.from, to: null, why: 'not a journal article (placeholder or the preprint itself)' }))} WHERE EXISTS (SELECT 1 FROM preprints WHERE id = ${q(c.id)} AND publication_doi = ${q(c.from)});`,
      `UPDATE preprints SET publication_doi = NULL, updated_at = datetime('now') WHERE id = ${q(c.id)} AND publication_doi = ${q(c.from)};`,
    )
  }
  writeFileSync(join(values.out, 'journal-fixes.sql'), sql.join('\n') + '\n')
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`
  writeFileSync(
    join(values.out, 'journal-fixes.csv'),
    [
      'id,from,to,how',
      ...fixes.map((f) => [f.id, f.from, f.to, f.how].map(cell).join(',')),
      ...cleared.map((c) => [c.id, c.from, '', 'cleared'].map(cell).join(',')),
    ].join('\n') + '\n',
  )
  writeFileSync(
    join(values.out, 'journal-unfixed.csv'),
    ['id,doi,title', ...unfixed.map((u) => [u.id, u.doi, u.title].map(cell).join(','))].join('\n') +
      '\n',
  )
  console.log(JSON.stringify(counts, null, 2))
}
