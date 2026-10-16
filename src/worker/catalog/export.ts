/**
 * Citation and data exports: RIS and BibTeX for reference managers and systematic reviews
 * (crum A5), CSV for spreadsheets, JSON Lines for scripts. Pure functions over summaries, so
 * one search result page or a single record exports the same way.
 */
import type { PreprintSummary } from './search'

export const EXPORT_FORMATS = ['ris', 'bibtex', 'csv', 'jsonl'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export const EXPORT_TYPES: Record<ExportFormat, { mime: string; ext: string }> = {
  ris: { mime: 'application/x-research-info-systems; charset=utf-8', ext: 'ris' },
  bibtex: { mime: 'application/x-bibtex; charset=utf-8', ext: 'bib' },
  csv: { mime: 'text/csv; charset=utf-8', ext: 'csv' },
  jsonl: { mime: 'application/x-ndjson; charset=utf-8', ext: 'jsonl' },
}

const year = (d: string | null) => (d ? d.slice(0, 4) : '')
const ymd = (d: string | null) => (d ? d.slice(0, 10) : '')

/** "Jane Q. Smith" → "Smith, Jane Q." — reference managers expect family name first. */
export function invertName(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length < 2) return name.trim()
  const last = parts.pop()!
  return `${last}, ${parts.join(' ')}`
}

export function toRis(rows: PreprintSummary[], baseUrl: string): string {
  return rows
    .map((r) => {
      const lines = [
        'TY  - UNPB',
        `TI  - ${oneLine(r.title)}`,
        ...r.authors.map((a) => `AU  - ${invertName(a.name)}`),
        `PY  - ${year(r.firstPostedAt)}`,
        `DA  - ${ymd(r.versionPostedAt).replace(/-/g, '/')}`,
        'PB  - PsyArXiv',
        'DB  - PsyArXiv',
        r.doi ? `DO  - ${r.doi}` : null,
        `UR  - ${baseUrl}${r.url}`,
        r.abstract ? `AB  - ${oneLine(r.abstract)}` : null,
        ...r.tags.map((t) => `KW  - ${oneLine(t)}`),
        ...r.subjects.map((s) => `KW  - ${s.name}`),
        r.state === 'withdrawn' ? 'N1  - Withdrawn' : null,
        'ER  - ',
      ]
      return lines.filter(Boolean).join('\r\n')
    })
    .join('\r\n\r\n')
}

function bibEscape(s: string): string {
  return s.replace(/[{}\\]/g, (c) => `\\${c}`).replace(/[&%$#_]/g, (c) => `\\${c}`)
}

export function bibKey(r: PreprintSummary): string {
  const first = r.authors[0]?.name.trim().split(/\s+/).pop() ?? 'anon'
  const ascii = first.normalize('NFKD').replace(/[^A-Za-z]/g, '') || 'anon'
  return `${ascii.toLowerCase()}${year(r.firstPostedAt)}${r.id}`
}

export function toBibtex(rows: PreprintSummary[], baseUrl: string): string {
  return rows
    .map((r) => {
      const fields: [string, string | null][] = [
        ['title', `{${bibEscape(oneLine(r.title))}}`],
        ['author', `{${r.authors.map((a) => bibEscape(invertName(a.name))).join(' and ')}}`],
        ['year', year(r.firstPostedAt) || null],
        ['publisher', '{PsyArXiv}'],
        ['doi', r.doi ? `{${r.doi}}` : null],
        ['url', `{${baseUrl}${r.url}}`],
        ['abstract', r.abstract ? `{${bibEscape(oneLine(r.abstract))}}` : null],
        ['keywords', r.tags.length ? `{${bibEscape(r.tags.join(', '))}}` : null],
        ['note', r.state === 'withdrawn' ? '{Withdrawn}' : null],
      ]
      const body = fields
        .filter(([, v]) => v)
        .map(([k, v]) => `  ${k} = ${v}`)
        .join(',\n')
      return `@misc{${bibKey(r)},\n${body}\n}`
    })
    .join('\n\n')
}

const CSV_COLUMNS = [
  'id',
  'title',
  'authors',
  'first_posted',
  'version',
  'version_posted',
  'doi',
  'publication_doi',
  'license',
  'subjects',
  'tags',
  'has_data',
  'has_prereg',
  'state',
  'url',
  'abstract',
] as const

function csvCell(v: string | number | boolean | null): string {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: PreprintSummary[], baseUrl: string): string {
  const out = [CSV_COLUMNS.join(',')]
  for (const r of rows) {
    out.push(
      [
        r.id,
        r.title,
        r.authors.map((a) => a.name).join('; '),
        ymd(r.firstPostedAt),
        r.version,
        ymd(r.versionPostedAt),
        r.doi,
        r.publicationDoi,
        r.license?.name ?? '',
        r.subjects.map((s) => s.name).join('; '),
        r.tags.join('; '),
        r.hasData,
        r.hasPrereg,
        r.state,
        `${baseUrl}${r.url}`,
        r.abstract,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  // A BOM so Excel opens UTF-8 names correctly.
  return '﻿' + out.join('\r\n') + '\r\n'
}

export function toJsonl(rows: PreprintSummary[], baseUrl: string): string {
  return rows
    .map((r) => JSON.stringify({ ...r, snippet: undefined, url: `${baseUrl}${r.url}` }))
    .join('\n')
}

export function render(format: ExportFormat, rows: PreprintSummary[], baseUrl: string): string {
  switch (format) {
    case 'ris':
      return toRis(rows, baseUrl)
    case 'bibtex':
      return toBibtex(rows, baseUrl)
    case 'csv':
      return toCsv(rows, baseUrl)
    case 'jsonl':
      return toJsonl(rows, baseUrl)
  }
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}
