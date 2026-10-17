import { resolve } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Builds only the React SPA. The Worker is bundled by wrangler from
// src/worker/index.ts — see wrangler.jsonc.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '~': resolve(import.meta.dirname, 'src') },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // The libraries change far less often than the site: in their own chunk, a deploy that
        // only touches our code leaves them cached in every reader's browser.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler|react-router|@tanstack)\//.test(id)) {
            return 'vendor'
          }
          if (/node_modules\/lucide-react\//.test(id)) return 'icons'
          return undefined
        },
      },
    },
  },
})
