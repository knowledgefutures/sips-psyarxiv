/**
 * How PsyArXiv's DOIs are formed: two settings (wrangler.jsonc `vars`). `DOI_PREFIX` is the
 * prefix every new DOI is under, and `DOI_SCHEME` the DOI's shape:
 *
 *  - `series` (the default), as OSF deposits since 2026-11-03: each preprint has a base DOI,
 *    `<prefix>/<id>` for one begun here and `<prefix>/osf.io/<id>` for one from OSF (OSF's plain
 *    DOI, under 10.31234), resolving to the latest version and listing every version as
 *    `hasVersion`; each version is `<base>_v<n>` (`seriesDoi`), `isVersionOf` the base and the
 *    version before it. PsyArXiv names both; Doily only checks the name is free.
 *  - `sibling`: Doily mints each version an opaque `<prefix>/<random>`, `isVersionOf` the
 *    version before it, and there is no base. For a copy that shares a test Doily project with
 *    another, where named DOIs would collide.
 *
 * A base is asked for when a preprint gets a new version or an edit under `series`
 * (`requestBaseDoi`), never in bulk: an old OSF preprint keeps its plain DOI as version 1's until
 * then.
 */
export const DOI_SCHEMES = ['series', 'sibling'] as const
export type VersionDoiScheme = (typeof DOI_SCHEMES)[number]

export interface DoiSettings {
  prefix: string
  scheme: VersionDoiScheme
}

/** wrangler.jsonc's values, for a setting that is absent or empty. */
export const DEFAULT_DOI_SETTINGS: DoiSettings = { prefix: '10.21428', scheme: 'series' }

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
    throw new Error(`DOI_SCHEME must be ${DOI_SCHEMES.join(' or ')}, not "${scheme}"`)
  }
  return { prefix, scheme: scheme as VersionDoiScheme }
}

/** What a create asks Doily for: a DOI it mints under a prefix, or the one PsyArXiv names. */
export type DoiTarget = { prefix: string } | { doi: string }

/** A preprint, as its DOIs are named from it. */
export interface PreprintName {
  preprintId: string
  /** The preprint came from OSF (`preprints.source`). */
  fromOsf: boolean
}

/** A version, as its DOI is formed from it. */
export interface VersionName extends PreprintName {
  version: number
}

export function doiTarget(settings: DoiSettings, v: VersionName): DoiTarget {
  if (settings.scheme === 'sibling') return { prefix: settings.prefix }
  return { doi: seriesDoi(settings.prefix, v) }
}

/** The preprint's base DOI: `<prefix>/<id>`, or OSF's plain `<prefix>/osf.io/<id>` for one from OSF. */
export function baseDoi(prefix: string, p: PreprintName): string {
  return `${prefix}/${p.fromOsf ? 'osf.io/' : ''}${p.preprintId}`
}

/** A version's DOI under `series`: the base DOI and `_v<n>`. */
export function seriesDoi(prefix: string, v: VersionName): string {
  return `${baseDoi(prefix, v)}_v${v.version}`
}

/** Whether a preprint came from OSF, whose DOIs `series` continues. */
export async function cameFromOsf(db: D1Database, preprintId: string): Promise<boolean> {
  const p = await db
    .prepare('SELECT source FROM preprints WHERE id = ?')
    .bind(preprintId)
    .first<{ source: string }>()
  return p?.source === 'osf'
}
