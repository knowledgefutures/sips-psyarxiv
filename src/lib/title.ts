import { useEffect } from 'react'

import { pageTitle } from '~/shared/page-title'

/**
 * Set the tab's title to "PsyArXiv · <title>" while this page is shown, and back to "PsyArXiv"
 * when it goes. `PageHeader` calls it with its title, so most pages need nothing more; pages
 * with a heading of their own call it directly. Null or empty (still loading) shows "PsyArXiv".
 */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = pageTitle(title)
    return () => {
      document.title = pageTitle()
    }
  }, [title])
}
