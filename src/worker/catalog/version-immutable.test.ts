// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * A version's metadata never changes once public: a change is a new version. This reads the SQL in the Worker and the import
 * tools, and fails on any statement that would change it in place. A version's state, withdrawal
 * and DOI may change; its title, abstract, license, statements, keywords, language, authors and
 * subjects may not, except where listed below. A new writer has to be added here, on purpose.
 */
const ROOT = join(import.meta.dirname, '../../..')
const DIRS = ['src/worker', 'tools']

/**
 * Columns one writer may change in place, and why. Keywords sit around the paper rather than in
 * it, so they change on the current version without a new one; they aren't in its DOI
 * record.
 */
const ALLOWED_COLUMNS: Record<string, Set<string>> = {
  'src/worker/routes/submissions.ts': new Set(['tags']),
  // An OSF-era version with no license takes the one its Crossref record has (only IS NULL).
  'tools/single-flow/import.ts': new Set(['license_id']),
}

/** Columns of `preprint_versions` that are about the version's life, not what it says. */
const LIFECYCLE = new Set(['state', 'withdrawn_at', 'withdrawal_reason', 'updated_at', 'doi'])

/** The writers allowed to touch metadata, and why. */
const ALLOWED: Record<string, string> = {
  // A takedown's purge blanks what the tombstone hides.
  'src/worker/moderation/removal.ts': 'purge',
  // Accept fills an imported version's abstract, only where it was never stored (IS NULL).
  'src/worker/moderation/publish.ts': 'abstract never stored',
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path)
    return /\.(ts|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : []
  })
}

const sources = DIRS.flatMap((d) => files(join(ROOT, d))).map((path) => ({
  path: relative(ROOT, path),
  text: readFileSync(path, 'utf8'),
}))

/**
 * Writers allowed to update `version_authors`, and why. A verified ORCID iD linked after
 * publication fills the account's entries that have none, and nothing else (Travis, 2026-12-16).
 * The OSF-era import writes Crossref's names, affiliations and ORCIDs (Travis, 2026-12-17).
 */
const ALLOWED_AUTHOR_WRITERS: Record<string, RegExp> = {
  'src/worker/published-orcid.ts':
    /UPDATE\s+version_authors\s+AS\s+va\s+SET\s+orcid\s*=\s*\?2\s+WHERE\s+\$\{fillable\}/i,
  // The one-time import of OSF-era authors as Crossref has them, by the rules in
  // tools/single-flow/rules.ts (Travis, 2026-12-17; planning: sips/psyarxiv/doi-single-flow.md).
  'tools/single-flow/import.ts': /UPDATE version_authors SET name = \$\{q\(e\.name\)\}/,
}

describe("a version's metadata is never changed in place", () => {
  it('no statement updates its authors or subjects', () => {
    const found = sources.filter(
      (s) =>
        /UPDATE\s+version_subjects\b/i.test(s.text) ||
        [...s.text.matchAll(/UPDATE\s+version_authors\b[\s\S]{0,80}/gi)].some(
          (m) => !ALLOWED_AUTHOR_WRITERS[s.path]?.test(m[0]),
        ),
    )
    expect(found.map((s) => s.path)).toEqual([])
  })

  it('the one author writer only fills an ORCID iD where there is none', () => {
    const text = sources.find((s) => s.path === 'src/worker/published-orcid.ts')?.text ?? ''
    expect(text).toMatch(ALLOWED_AUTHOR_WRITERS['src/worker/published-orcid.ts']!)
    expect(text).toMatch(/const fillable = `va\.orcid IS NULL/)
  })

  it('updates of a version row change only its state, withdrawal and DOI', () => {
    const offending: string[] = []
    for (const s of sources) {
      for (const m of s.text.matchAll(/UPDATE\s+preprint_versions\s+SET\s+([\s\S]*?)\s+WHERE/gi)) {
        const columns = [...m[1]!.matchAll(/(?:^|,)\s*([a-z_]+)\s*=/g)].map((c) => c[1]!)
        const metadata = columns.filter(
          (c) => !LIFECYCLE.has(c) && !ALLOWED_COLUMNS[s.path]?.has(c),
        )
        if (metadata.length && !ALLOWED[s.path]) offending.push(`${s.path}: ${metadata.join(', ')}`)
      }
    }
    expect(offending).toEqual([])
  })

  it('the check sees the writers it allows', () => {
    for (const path of Object.keys(ALLOWED)) {
      expect(sources.find((s) => s.path === path)?.text).toMatch(/UPDATE\s+preprint_versions/i)
    }
  })
})
