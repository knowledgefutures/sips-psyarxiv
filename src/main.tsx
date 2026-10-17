import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import App from '~/App'
import { PRELOAD_ELEMENT_ID, type PreloadEntry } from '~/shared/preload'

import '~/global.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 } },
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
