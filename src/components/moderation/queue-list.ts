/**
 * The submissions list's views and filters, shared with the review screen: a review opened from
 * the list carries the list's own parameters (`tab`, `q`, `sort`, …) in its address, so previous,
 * next, and where a decision goes on to follow the same list (worker/moderation/queue-filter.ts).
 */

export const QUEUE_TABS: { key: string; label: string; params: Record<string, string> }[] = [
  { key: 'all', label: 'All', params: {} },
  { key: 'unflagged', label: 'Unflagged', params: { unflagged: '1' } },
  { key: 'flagged', label: 'Flagged', params: { flagged: '1' } },
  {
    key: 'second_opinion',
    label: 'Second opinion',
    params: { flag: 'second_opinion' },
  },
  { key: 'tricky', label: 'Tricky', params: { flag: 'tricky' } },
  { key: 'language', label: 'Language', params: { flag: 'language' } },
  { key: 'spam', label: 'Possible spam', params: { flag: 'spam' } },
  { key: 'appeal', label: 'Appeals', params: { flag: 'appeal' } },
  { key: 'training', label: 'Training cases', params: { flag: 'training' } },
  { key: 'versions', label: 'New versions', params: { type: 'version' } },
  { key: 'with_authors', label: 'With authors', params: { state: 'revisions' } },
  // Rejections the authors have appealed, waiting for an admin (submissions/appeal.ts); not yet
  // back in the queue, so apart from the Appeals flag, which marks reopened ones.
  { key: 'appeal_requests', label: 'Appeal requests', params: { state: 'appeals' } },
]

/** Moderators start with what nobody has flagged; All is a tab like the others. */
export const DEFAULT_TAB = 'unflagged'

const FILTER_KEYS = ['q', 'language', 'authors', 'sort', 'submitter'] as const

export function queueTab(params: URLSearchParams) {
  const key = params.get('tab') ?? DEFAULT_TAB
  return QUEUE_TABS.find((t) => t.key === key) ?? QUEUE_TABS[0]!
}

/** The API query for the list a page's parameters describe. */
export function queueQuery(params: URLSearchParams): string {
  const qs = new URLSearchParams(queueTab(params).params)
  for (const k of FILTER_KEYS) {
    const v = params.get(k)
    if (v) qs.set(k, v)
  }
  return qs.toString()
}

/**
 * The list's parameters to carry onto a review, with the tab always named (the list's default
 * is Unflagged). Empty on a review opened from elsewhere, which then follows the whole queue.
 */
export function listSearch(params: URLSearchParams, fromList: boolean): string {
  if (!fromList && !params.get('tab')) return ''
  const out = new URLSearchParams({ tab: queueTab(params).key })
  for (const k of FILTER_KEYS) {
    const v = params.get(k)
    if (v) out.set(k, v)
  }
  return out.toString()
}

/** `path`, with a query string when there is one. */
export const withSearch = (path: string, search: string) => (search ? `${path}?${search}` : path)
