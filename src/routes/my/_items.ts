/**
 * My preprints' records as one list: each submission and posted preprint as an item with its
 * tab, its last activity and the text a search matches. Accepted submissions are not items:
 * the posted preprint is that record, and lists them under its details.
 */
import { parseSqlTime } from '~/shared/sql-time'
import type { MyPreprintRow, MySubmissionRow } from '~/shared/submission'

export type Tab = 'all' | 'drafts' | 'progress' | 'posted' | 'past'
export type Sort = 'recent' | 'title'

export const TABS: { key: Tab; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'drafts', label: 'Drafts' },
  { key: 'progress', label: 'In progress' },
  { key: 'posted', label: 'Posted' },
  { key: 'past', label: 'Not accepted' },
]

export function isTab(s: string | null): s is Tab {
  return TABS.some((t) => t.key === s)
}

/** `key` is unique across kinds; `text` is what a search reads, lowercased once. */
type Common = { key: string; id: string; at: number; text: string }
export type Item =
  | (Common & { kind: 'submission'; tab: Exclude<Tab, 'all'>; s: MySubmissionRow })
  | (Common & { kind: 'preprint'; tab: 'posted'; p: MyPreprintRow })

/** The latest of some stored times, in ms; 0 for none. */
const latest = (...ds: (string | null | undefined)[]) =>
  Math.max(0, ...ds.map((d) => (d ? parseSqlTime(d).getTime() || 0 : 0)))

/**
 * A submission's last activity: a draft's last edit; otherwise its last submit or decision. Not
 * `updatedAt` there: an OSF-era row's is the day it was imported.
 */
const submissionAt = (s: MySubmissionRow) =>
  s.state === 'draft'
    ? latest(s.updatedAt, s.createdAt)
    : latest(s.submittedAt, s.decidedAt) || latest(s.createdAt)

function submissionTab(s: MySubmissionRow): Exclude<Tab, 'all'> {
  if (s.state === 'draft') return 'drafts'
  if (s.state === 'pending' || s.state === 'revisions_requested') return 'progress'
  if (s.state === 'accepted') return 'posted'
  return 'past'
}

/**
 * Every record as an item. An accepted submission is left out when its preprint is listed (it
 * is that preprint); one whose preprint isn't, which shouldn't happen, stays under Posted.
 */
export function toItems(subs: MySubmissionRow[], preprints: MyPreprintRow[]): Item[] {
  const listed = new Set(preprints.map((p) => p.id))
  const items: Item[] = []
  for (const s of subs) {
    if (s.state === 'accepted' && s.preprintId && listed.has(s.preprintId)) continue
    items.push({
      kind: 'submission',
      key: `s:${s.id}`,
      id: s.id,
      tab: submissionTab(s),
      at: submissionAt(s),
      text: [s.title || 'Untitled submission', s.preprintId ?? ''].join(' ').toLowerCase(),
      s,
    })
  }
  for (const p of preprints)
    items.push({
      kind: 'preprint',
      key: `p:${p.id}`,
      id: p.id,
      tab: 'posted',
      at: latest(p.versionPostedAt, p.firstPostedAt, p.withdrawal?.createdAt),
      text: [p.title, p.id, p.doi ?? ''].join(' ').toLowerCase(),
      p,
    })
  return items
}

/** Accepted submissions by their preprint, for the preprint's details. */
export function acceptedByPreprint(subs: MySubmissionRow[]): Map<string, MySubmissionRow[]> {
  const out = new Map<string, MySubmissionRow[]>()
  for (const s of subs) {
    if (s.state !== 'accepted' || !s.preprintId) continue
    out.set(s.preprintId, [...(out.get(s.preprintId) ?? []), s])
  }
  for (const list of out.values()) list.sort((a, b) => (b.version ?? 0) - (a.version ?? 0))
  return out
}

export const itemTitle = (i: Item) =>
  (i.kind === 'submission' ? i.s.title : i.p.title) || 'Untitled submission'

/** Whether an item matches the search: words of its title, in any order, or its preprint id. */
export function matches(i: Item, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return words.every((w) => i.text.includes(w))
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

export function sortItems(items: Item[], sort: Sort): Item[] {
  return [...items].sort((a, b) =>
    sort === 'title' ? collator.compare(itemTitle(a), itemTitle(b)) || b.at - a.at : b.at - a.at,
  )
}

/** The items a tab shows, searched and sorted. */
export function shown(items: Item[], tab: Tab, q: string, sort: Sort): Item[] {
  return sortItems(
    items.filter((i) => (tab === 'all' || i.tab === tab) && matches(i, q)),
    sort,
  )
}
