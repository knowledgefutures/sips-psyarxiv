/**
 * Lets Node run the worker's TypeScript as the tool imports it: `~/` is src/, and an import
 * without an extension finds its `.ts` file, as Vite and tsconfig resolve them.
 */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const src = new URL('../../src/', import.meta.url)

registerHooks({
  resolve(specifier, context, next) {
    let spec = specifier
    if (spec.startsWith('~/')) spec = new URL(spec.slice(2), src).href
    const local = spec.startsWith('.') || spec.startsWith('file:')
    if (local && !/\.[cm]?[jt]sx?$/.test(spec)) {
      const base = context.parentURL ? new URL(spec, context.parentURL) : new URL(spec)
      for (const ext of ['.ts', '/index.ts']) {
        const file = fileURLToPath(base) + ext
        if (existsSync(file)) return next(pathToFileURL(file).href, context)
      }
    }
    return next(spec, context)
  },
})
