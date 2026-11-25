/**
 * How PsyArXiv's DOIs are named, as OSF has deposited them since 2026-11-03. One setting
 * (wrangler.jsonc `vars`), `DOI_PREFIX`, the prefix every new DOI is under.
 *
 * Each preprint has a base DOI, `<prefix>/<id>` for one begun here and `<prefix>/osf.io/<id>` for
 * one from OSF (OSF's plain DOI, under 10.31234), resolving to the latest version and listing
 * every version as `hasVersion`; each version is `<base>_v<n>` (`versionDoi`), `isVersionOf` the
 * base and the version before it. PsyArXiv names them all; Doily only checks the name is free.
 *
 * A base is asked for when a preprint gets a new version or an edit (`requestBaseDoi`), never in
 * bulk: an old OSF preprint keeps its plain DOI as version 1's until then.
 */
export interface DoiSettings {
  prefix: string
}

/** wrangler.jsonc's value, for a setting that is absent or empty. */
export const DEFAULT_DOI_SETTINGS: DoiSettings = { prefix: '10.21428' }

/** A DOI prefix: `10.` and 4 to 9 digits, as Doily and the manifest have it. */
const DOI_PREFIX = /^10\.\d{4,9}$/

/** `DOI_PREFIX`, checked. A wrong value throws, so no DOI is sent until it is fixed. */
export function doiSettings(env: { DOI_PREFIX?: string | undefined }): DoiSettings {
  const prefix = env.DOI_PREFIX?.trim() || DEFAULT_DOI_SETTINGS.prefix
  if (!DOI_PREFIX.test(prefix)) {
    throw new Error(`DOI_PREFIX must be a DOI prefix (10. and 4 to 9 digits), not "${prefix}"`)
  }
  return { prefix }
}

/** A preprint, as its DOIs are named from it. */
export interface PreprintName {
  preprintId: string
  /** The preprint came from OSF (`preprints.source`). */
  fromOsf: boolean
}

/** A version, as its DOI is named from it. */
export interface VersionName extends PreprintName {
  version: number
}

/** The preprint's base DOI: `<prefix>/<id>`, or OSF's plain `<prefix>/osf.io/<id>` for one from OSF. */
export function baseDoi(prefix: string, p: PreprintName): string {
  return `${prefix}/${p.fromOsf ? 'osf.io/' : ''}${p.preprintId}`
}

/** A version's DOI: the base DOI and `_v<n>`. */
export function versionDoi(prefix: string, v: VersionName): string {
  return `${baseDoi(prefix, v)}_v${v.version}`
}

/** Whether a preprint came from OSF, whose DOIs keep `osf.io/`. */
export async function cameFromOsf(db: D1Database, preprintId: string): Promise<boolean> {
  const p = await db
    .prepare('SELECT source FROM preprints WHERE id = ?')
    .bind(preprintId)
    .first<{ source: string }>()
  return p?.source === 'osf'
}
