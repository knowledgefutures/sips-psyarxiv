import { useQuery } from '@tanstack/react-query'

import { apiGet } from '~/lib/api-client'

/**
 * Fetch a page's data by URL. v3 read this from server-rendered data first; the SPA fetches,
 * and React Query caches by `key` + URL so going back to a page is instant.
 */
export function usePageData<T>(key: string, url: string | null) {
  const q = useQuery<T>({
    queryKey: [key, url],
    queryFn: () => apiGet<T>(url!),
    enabled: url != null,
  })
  return { data: q.data ?? null, loading: q.isLoading, error: q.error, reload: q.refetch }
}
