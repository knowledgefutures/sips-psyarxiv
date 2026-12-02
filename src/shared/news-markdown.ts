/**
 * What a news post can hold, as TipTap extensions: the editor on the staff page edits with
 * them, and they decide which Markdown the stored body is written in. Kept apart from React so
 * the import script (tools/news/) can put the old posts through the same round trip.
 */
import { flattenExtensions, type AnyExtension } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'

/** The title is the page's h1, so a post's own headings start at h2. */
export const NEWS_HEADING_LEVELS = [2, 3, 4] as const

export function newsExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [...NEWS_HEADING_LEVELS] },
      // Markdown has no underline.
      underline: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    Image,
    TableKit.configure({ table: { resizable: false } }),
  ]
}

/** Markdown in, Markdown out, the way the editor would write it. */
export function normalizeNewsMarkdown(markdown: string): string {
  const manager = new MarkdownManager({ extensions: flattenExtensions(newsExtensions()) })
  return manager.serialize(manager.parse(markdown)).trim()
}
