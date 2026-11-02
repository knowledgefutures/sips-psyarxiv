/**
 * Preprint addresses. Each version has its own page, `/preprint/<id>/v<n>`, which never changes
 * what it shows. `/preprint/<id>` is the link to the work: it redirects to the latest version
 * (302, since the target moves when a version is added).
 *
 * OSF wrote versions as `<id>_v<n>` (`7hcjw_v2`), the form the version DOIs keep
 * (`10.31234/osf.io/7hcjw_v2`). Those paths, and OSF's `/preprints/psyarxiv/<id>`, redirect
 * permanently to the clean form.
 */

/** `/preprint/<id>`, or `/preprint/<id>/v<n>` for one version. */
export function preprintPath(id: string, version?: number | null): string {
  const base = `/preprint/${encodeURIComponent(id)}`
  return version ? `${base}/v${version}` : base
}

/** An OSF-style id with its version (`7hcjw_v2`) split apart; null when it has none. */
export function splitVersionedId(raw: string): { id: string; version: number } | null {
  const m = /^(.+)_v(\d+)$/i.exec(raw)
  if (!m) return null
  const version = Number(m[2])
  return version > 0 ? { id: m[1]!, version } : null
}

/** The version number in a path segment: `v2` (or a bare `2`); null for anything else. */
export function parseVersionSegment(segment: string): number | null {
  const m = /^v?(\d+)$/i.exec(segment)
  if (!m) return null
  const n = Number(m[1])
  return n > 0 && Number.isSafeInteger(n) ? n : null
}

/**
 * A bare OSF guid or guid with version at the site root (`/7hcjw`, `/7hcjw_v1`), the short links
 * psyarxiv.org used to forward to OSF. Five characters of OSF's guid alphabet.
 */
export function legacyRootId(pathname: string): string | null {
  const m = /^\/([a-z0-9]{5}(?:_v\d+)?)\/?$/i.exec(pathname)
  return m ? m[1]!.toLowerCase() : null
}
