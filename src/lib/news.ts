/** News posts for the public pages: the list, one post, and a post's Markdown as safe HTML. */
import { useQuery } from '@tanstack/react-query'
import DOMPurify from 'dompurify'
import { marked } from 'marked'

import type { NewsNeighbor, NewsPost, NewsSummary } from '~/shared/news'

import { ApiError, apiGet } from './api-client'

export function useNewsList() {
  return useQuery({
    queryKey: ['news'],
    queryFn: async () => (await apiGet<{ posts: NewsSummary[] }>('/api/v1/news')).posts,
    staleTime: 5 * 60_000,
  })
}

/** One published post and its neighbors; null when there is none at this address. */
export function useNewsPost(slug: string) {
  return useQuery({
    queryKey: ['news', slug],
    queryFn: async () => {
      try {
        return await apiGet<{
          post: NewsPost
          newer: NewsNeighbor | null
          older: NewsNeighbor | null
        }>(`/api/v1/news/${encodeURIComponent(slug)}`)
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 404) return null
        throw err
      }
    },
    staleTime: 5 * 60_000,
  })
}

export function newsHtml(markdown: string): string {
  return DOMPurify.sanitize(marked.parse(markdown, { async: false, gfm: true }))
}
