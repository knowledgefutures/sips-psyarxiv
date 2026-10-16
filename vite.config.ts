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
  },
})
