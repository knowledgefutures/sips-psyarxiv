/**
 * How a version's DOI is formed. Not settled with SIPS yet, so it is two settings
 * (wrangler.jsonc `vars`): `DOI_PREFIX`, the prefix every version DOI is under, and `DOI_SCHEME`,
 * the DOI's shape:
 *
 *  - `sibling` (the default): Doily mints each version its own opaque DOI, `<prefix>/<random>`,
 *    which lists every earlier version's DOI as `isVersionOf`. What OSF did with `_v<n>`, without
 *    the pattern in the DOI.
 *  - `series`: PsyArXiv names each version's DOI from the preprint's id and version number,
 *    continuing OSF's `10.31234/osf.io/<id>_v<n>` (`seriesDoi`), with the same `isVersionOf`.
 *  - `child`: the work has a DOI, and each version is minted under it, `<work DOI>/<random>`,
 *    with `isVersionOf` the work. Needs the work's own deposit (one per preprint, carrying the
 *    latest version), which is not built: `loadVersionRecord` returns no `workDoi` yet.
 */
export const DOI_SCHEMES = ['sibling', 'child', 'series'] as const
export type VersionDoiScheme = (typeof DOI_SCHEMES)[number]

export interface DoiSettings {
  prefix: string
  scheme: VersionDoiScheme
}

/** wrangler.jsonc's values, for a setting that is absent or empty. */
export const DEFAULT_DOI_SETTINGS: DoiSettings = { prefix: '10.21428', scheme: 'sibling' }

/** A DOI prefix: `10.` and 4 to 9 digits, as Doily and the manifest have it. */
const DOI_PREFIX = /^10\.\d{4,9}$/

/** `DOI_PREFIX` and `DOI_SCHEME`, checked. A wrong value throws, so no DOI is sent until it is fixed. */
export function doiSettings(env: {
  DOI_PREFIX?: string | undefined
  DOI_SCHEME?: string | undefined
}): DoiSettings {
  const prefix = env.DOI_PREFIX?.trim() || DEFAULT_DOI_SETTINGS.prefix
  const scheme = env.DOI_SCHEME?.trim() || DEFAULT_DOI_SETTINGS.scheme
  if (!DOI_PREFIX.test(prefix)) {
    throw new Error(`DOI_PREFIX must be a DOI prefix (10. and 4 to 9 digits), not "${prefix}"`)
  }
  if (!DOI_SCHEMES.includes(scheme as VersionDoiScheme)) {
    throw new Error(`DOI_SCHEME must be ${DOI_SCHEMES.join(', ')}, not "${scheme}"`)
  }
  return { prefix, scheme: scheme as VersionDoiScheme }
}

/** Where a new DOI is minted: under a prefix, or under a DOI we own (a child of it). */
export type MintTarget = { prefix: string } | { mintUnder: string }

/** What a create asks Doily for: a DOI it mints, or the one PsyArXiv names. */
export type DoiTarget = MintTarget | { doi: string }

/** A version, as its DOI is formed from it. */
export interface VersionName {
  preprintId: string
  version: number
  /** The preprint came from OSF (`preprints.source`). */
  fromOsf: boolean
  /** The work's DOI, for `child`; null otherwise. */
  workDoi: string | null
}

export function doiTarget(settings: DoiSettings, v: VersionName): DoiTarget {
  if (settings.scheme === 'sibling') return { prefix: settings.prefix }
  if (settings.scheme === 'series') return { doi: seriesDoi(settings.prefix, v) }
  if (!v.workDoi) throw new Error('A version DOI under its work needs the work DOI first')
  return { mintUnder: v.workDoi }
}

/** `series`: OSF's form, `osf.io/<id>_v<n>`, for a preprint from OSF; `<id>_v<n>` for one begun here. */
export function seriesDoi(prefix: string, v: Omit<VersionName, 'workDoi'>): string {
  return `${prefix}/${v.fromOsf ? 'osf.io/' : ''}${v.preprintId}_v${v.version}`
}

/** Whether a preprint came from OSF, whose DOIs `series` continues. */
export async function cameFromOsf(db: D1Database, preprintId: string): Promise<boolean> {
  const p = await db
    .prepare('SELECT source FROM preprints WHERE id = ?')
    .bind(preprintId)
    .first<{ source: string }>()
  return p?.source === 'osf'
}
