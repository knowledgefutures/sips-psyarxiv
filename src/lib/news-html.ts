/** A news post's Markdown as safe HTML. Only the post page imports this. */
import DOMPurify from 'dompurify'
import { marked } from 'marked'

export function newsHtml(markdown: string): string {
  return DOMPurify.sanitize(marked.parse(markdown, { async: false, gfm: true }))
}
