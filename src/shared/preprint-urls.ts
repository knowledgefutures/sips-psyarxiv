/**
 * Preprint addresses. Each version has its own page, `/preprint/<id>/v<n>`, which never changes
 * what it shows. `/preprint/<id>` is the link to the work: it redirects to the latest version
 * (302, since the target moves when a version is added).
 *
 * Pre-2025 OSF versions could hold several files (sub-versions 2.1, 2.2, 2.3); each earlier one
 * has its own page, `/preprint/<id>/v2.1`. The last is the version itself, so `/v2.3` redirects
 * to `/v2`: one address per file.
 *
 * OSF wrote versions as `<id>_v<n>` (`7hcjw_v2`), the form the version DOIs keep
 * (`10.31234/osf.io/7hcjw_v2`). Those paths, and OSF's `/preprints/psyarxiv/<id>`, redirect
 * permanently to the clean form.
 */

/** `/preprint/<id>`, `/preprint/<id>/v<n>` for one version, `/v<n>.<r>` for a sub-version. */
export function preprintPath(id: string, version?: number | null, sub?: number | null): string {
  const base = `/preprint/${encodeURIComponent(id)}`
  if (!version) return base
  return sub ? `${base}/v${version}.${sub}` : `${base}/v${version}`
}

/**
 * A version's PDF, beside its page: `/preprint/<id>/v2.pdf`, `/v2.1.pdf`. Google Scholar takes
 * `citation_pdf_url` only when the file is in the same subdirectory as the page it is on;
 * otherwise it reads the PDF as a separate document, without the page's citation tags.
 */
export function preprintPdfPath(id: string, version: number, sub?: number | null): string {
  return `${preprintPath(id, version, sub)}.pdf`
}

/** A version segment as written in addresses: `v2`, `v2.1`. */
export function versionSegment(version: number, sub?: number | null): string {
  return sub ? `v${version}.${sub}` : `v${version}`
}

/** An OSF-style id with its version (`7hcjw_v2`) split apart; null when it has none. */
export function splitVersionedId(raw: string): { id: string; version: number } | null {
  const m = /^(.+)_v(\d+)$/i.exec(raw)
  if (!m) return null
  const version = Number(m[2])
  return version > 0 ? { id: m[1]!, version } : null
}

/**
 * The version, and sub-version if any, in a path segment: `v2`, `v2.1` (or bare `2`, `2.1`);
 * null for anything else.
 */
export function parseVersionSegment(
  segment: string,
): { version: number; sub: number | null } | null {
  const m = /^v?(\d+)(?:\.(\d+))?$/i.exec(segment)
  if (!m) return null
  const version = Number(m[1])
  const sub = m[2] == null ? null : Number(m[2])
  const ok = (n: number) => n > 0 && Number.isSafeInteger(n)
  return ok(version) && (sub == null || ok(sub)) ? { version, sub } : null
}

/**
 * The site's own five-character names at the root, which an OSF guid could otherwise be read
 * as: pages, old addresses the app redirects, and asset folders. preprint-urls.test.ts fails
 * when the app gains one that is not here.
 */
export const ROOT_NAMES = new Set(['about', 'admin', 'brand', 'login', 'staff', 'stats', 'terms'])

/**
 * A bare OSF guid or guid with version at the site root (`/7hcjw`, `/7hcjw_v1`), the short links
 * psyarxiv.org used to forward to OSF, and where osf.io now forwards its preprint links. Five
 * characters of OSF's guid alphabet, not one of the site's own names.
 */
export function legacyRootId(pathname: string): string | null {
  const m = /^\/([a-z0-9]{5})(_v\d+)?\/?$/i.exec(pathname)
  if (!m || ROOT_NAMES.has(m[1]!.toLowerCase())) return null
  return (m[1]! + (m[2] ?? '')).toLowerCase()
}
