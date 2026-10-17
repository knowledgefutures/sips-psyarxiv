/**
 * Data the Worker inlines into the HTML shell, so the first page a reader lands on renders
 * without waiting for its API calls. The home page and preprint pages are the entry points
 * (search engines, DOIs, links), so they carry their data; the SPA seeds React Query with it
 * before the first render (src/main.tsx).
 *
 * The keys here must be the React Query keys the pages use (src/lib/catalog.ts).
 */

export const PRELOAD_ELEMENT_ID = 'px-preload'

export interface PreloadEntry {
  key: readonly unknown[]
  data: unknown
}

/** The home page's "Recently posted" query. */
export const HOME_RECENT_QUERY = 'sort=newest&per_page=6'

export const preloadKey = {
  stats: () => ['stats'] as const,
  search: (query: string) => ['search', query] as const,
  preprint: (id: string) => ['preprint', id] as const,
}

/** Serialise for a `<script type="application/json">`: nothing in it can close the tag. */
export function serialisePreload(entries: PreloadEntry[]): string {
  return JSON.stringify(entries).replace(/</g, '\\u003c')
}
