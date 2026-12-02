/** News posts: what the public API returns, and the rules both sides apply. */

/** A post in the list: no body. */
export interface NewsSummary {
  slug: string
  title: string
  authorName: string | null
  tags: string[]
  /** `YYYY-MM-DD HH:MM:SS`, UTC. */
  publishedAt: string
  excerpt: string
}

export interface NewsPost extends NewsSummary {
  /** Markdown. */
  body: string
  updatedAt: string
}

export interface NewsNeighbor {
  slug: string
  title: string
  publishedAt: string
}

/** A post as the staff editor sees it, drafts included. */
export interface NewsDraft {
  id: string
  slug: string
  title: string
  body: string
  authorName: string | null
  tags: string[]
  publishedAt: string | null
  revision: number
  updatedAt: string
  updatedByName: string | null
}

/** A post's address: lowercase words joined by hyphens. */
export const NEWS_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const MAX_NEWS_SLUG = 120
export const MAX_NEWS_TITLE = 300
export const MAX_NEWS_BODY = 200_000
export const MAX_NEWS_TAGS = 12
export const MAX_NEWS_IMAGE_BYTES = 10 * 1024 * 1024

export function slugify(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

/** A post's state by its publication date: none, later, or past. */
export function newsStatus(
  publishedAt: string | null,
  at = Date.now(),
): 'Draft' | 'Scheduled' | 'Published' {
  if (!publishedAt) return 'Draft'
  return new Date(newsDate(publishedAt)).getTime() > at ? 'Scheduled' : 'Published'
}

/** A stored timestamp as an ISO string a browser reads as UTC. */
export const newsDate = (sqlTime: string) => `${sqlTime.replace(' ', 'T')}Z`

/** The text of a Markdown body, without its markup: for excerpts, word counts, and search. */
export function markdownText(markdown: string): string {
  return (
    markdown
      // Table rows and their divider lines.
      .replace(/^\s*\|.*\|\s*$/gm, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
      .replace(/^\s*([-*_]\s*){3,}$/gm, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1')
      .replace(/(\*\*|__|\*|_|~~|`)/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** The opening of a post, cut at a word, for lists. */
export function newsExcerpt(markdown: string, max = 280): string {
  const text = markdownText(markdown)
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

/** Minutes at about 230 words a minute, never under one. */
export function readingMinutes(markdown: string): number {
  const words = markdownText(markdown).split(' ').filter(Boolean).length
  return Math.max(1, Math.round(words / 230))
}
