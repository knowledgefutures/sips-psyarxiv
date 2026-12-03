import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import App from '~/App'
import { retryDelay, shouldRetry } from '~/lib/api-client'
import { PRELOAD_ELEMENT_ID, type PreloadEntry } from '~/shared/preload'

// Source Sans 3, served from /assets with the build rather than from Google Fonts.
import '@fontsource-variable/source-sans-3/wght.css'
import '@fontsource-variable/source-sans-3/wght-italic.css'
import '~/global.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: shouldRetry, retryDelay, refetchOnWindowFocus: false, staleTime: 60_000 },
  },
})

/**
 * Data the Worker inlined into the shell for this page (src/worker/routes/pages.ts): put it in
 * the query cache before the first render, so the page draws with it instead of a skeleton.
 */
function seedFromShell() {
  const el = document.getElementById(PRELOAD_ELEMENT_ID)
  if (!el?.textContent) return
  try {
    for (const { key, data } of JSON.parse(el.textContent) as PreloadEntry[]) {
      queryClient.setQueryData(key, data)
    }
  } catch (err) {
    console.warn('[preload] ignored', err)
  }
  el.remove()
}
seedFromShell()

/**
 * After a deploy, a page loaded before it may ask for a code chunk that no longer exists.
 * Reload once to pick up the new version instead of leaving a blank page; the session flag
 * stops a loop if the chunk is genuinely missing.
 */
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (sessionStorage.getItem('px:reloaded-for-chunk')) return
    sessionStorage.setItem('px:reloaded-for-chunk', '1')
  } catch {
    return
  }
  event.preventDefault()
  window.location.reload()
})
// A page that loaded cleanly re-arms the reload for the next deploy.
setTimeout(() => {
  try {
    sessionStorage.removeItem('px:reloaded-for-chunk')
  } catch {
    // Storage unavailable: nothing to re-arm.
  }
}, 10_000)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
