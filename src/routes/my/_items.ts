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

export type Item =
  | { kind: 'submission'; id: string; tab: Exclude<Tab, 'all'>; at: number; s: MySubmissionRow }
  | { kind: 'preprint'; id: string; tab: 'posted'; at: number; p: MyPreprintRow }

const time = (...ds: (string | null | undefined)[]) => {
  for (const d of ds) if (d) return parseSqlTime(d).getTime() || 0
  return 0
}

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
      id: s.id,
      tab: submissionTab(s),
      at: time(s.decidedAt, s.submittedAt, s.updatedAt, s.createdAt),
      s,
    })
  }
  for (const p of preprints)
    items.push({
      kind: 'preprint',
      id: p.id,
      tab: 'posted',
      at: Math.max(time(p.versionPostedAt, p.firstPostedAt), time(p.withdrawal?.createdAt)),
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
  if (!words.length) return true
  const hay = [
    itemTitle(i),
    i.kind === 'preprint' ? i.p.id : (i.s.preprintId ?? ''),
    i.kind === 'preprint' ? (i.p.doi ?? '') : '',
  ]
    .join(' ')
    .toLowerCase()
  return words.every((w) => hay.includes(w))
}

export function sortItems(items: Item[], sort: Sort): Item[] {
  return [...items].sort((a, b) =>
    sort === 'title'
      ? itemTitle(a).localeCompare(itemTitle(b), 'en', { sensitivity: 'base' }) || b.at - a.at
      : b.at - a.at,
  )
}

/** The items a tab shows, searched and sorted. */
export function shown(items: Item[], tab: Tab, q: string, sort: Sort): Item[] {
  return sortItems(
    items.filter((i) => (tab === 'all' || i.tab === tab) && matches(i, q)),
    sort,
  )
}
