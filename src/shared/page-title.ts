/**
 * The browser tab's title: "PsyArXiv · <page>", or "PsyArXiv" alone. The SPA sets it per page
 * (`useDocumentTitle`, src/lib/title.ts); the Worker writes it into preprint pages' HTML, so
 * crawlers and link previews read the same title the page shows.
 */
export const SITE_NAME = 'PsyArXiv'

export function pageTitle(title?: string | null): string {
  const t = title?.trim()
  return t ? `${SITE_NAME} · ${t}` : SITE_NAME
}
