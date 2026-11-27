/**
 * How far into a list of preprints pages go. A page is read with `OFFSET`, so page N reads every
 * row before it: page 9,001 of a large subject took 2.4 s of D1 (load test, 2026-11-25). Readers
 * almost never go this deep; scripts that want everything have the yearly bulk files.
 */
export const MAX_PAGED_RESULTS = 10_000

/** The last page that can be asked for: the list's last, or the last within the limit. */
export function lastPage(total: number, perPage: number): number {
  if (perPage <= 0) return 1
  return Math.max(1, Math.min(Math.ceil(total / perPage), Math.ceil(MAX_PAGED_RESULTS / perPage)))
}

/** Whether a page starts past the limit. */
export function pastPagingLimit(page: number, perPage: number): boolean {
  return perPage > 0 && (page - 1) * perPage >= MAX_PAGED_RESULTS
}
