import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { legacyRootId, ROOT_NAMES } from './preprint-urls'

const root = join(__dirname, '..', '..')

/** Every first path segment the site answers on its own: pages, the app's redirects, assets. */
function rootNames(): string[] {
  const pages = readdirSync(join(root, 'src/routes'))
    .filter((f) => !f.startsWith('_') && f !== 'index.tsx')
    .map((f) => f.replace(/\.tsx$/, ''))
  const app = [
    ...readFileSync(join(root, 'src/App.tsx'), 'utf8').matchAll(/path="\/([^"/*]+)/g),
  ].map((m) => m[1]!)
  const assets = readdirSync(join(root, 'public'))
  return [...pages, ...app, ...assets]
}

describe('legacyRootId', () => {
  it('reads an OSF guid, with or without its version, at the root', () => {
    expect(legacyRootId('/7hcjw')).toBe('7hcjw')
    expect(legacyRootId('/7HCJW/')).toBe('7hcjw')
    expect(legacyRootId('/7hcjw_v2')).toBe('7hcjw_v2')
    expect(legacyRootId('/7hcjw/download')).toBeNull()
    expect(legacyRootId('/search')).toBeNull()
  })

  it("never takes one of the site's own names for a guid", () => {
    for (const name of rootNames()) {
      expect(legacyRootId(`/${name}`), `/${name}: add it to ROOT_NAMES`).toBeNull()
      expect(legacyRootId(`/${name}_v1`), `/${name}_v1`).toBeNull()
    }
    expect(ROOT_NAMES.has('about')).toBe(true)
  })
})
