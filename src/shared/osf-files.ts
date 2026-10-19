/**
 * OSF file revisions. Before 2025 a new manuscript on OSF replaced the version's file and kept
 * the old one as a revision, instead of making a new version with its own DOI. We show those
 * revisions as sub-versions: version 1's revisions are 1.1, 1.2 and so on.
 */

/** One stored revision (`preprint_versions.file_history`). */
export interface FileRevision {
  n: number
  at: string | null
  size: number | null
  /** OSF's download link for this revision. */
  url: string | null
  /** OSF's viewer host when the file is stored outside the US region. */
  mfr?: string
}

/**
 * OSF's embeddable viewer (MFR) for a download link: the region's MFR host and the link with
 * `direct&mode=render`. This is the link OSF's own API gives as `links.render`.
 */
export function osfViewUrl(download: string, mfr = 'https://mfr.osf.io'): string {
  const sep = download.includes('?') ? '&' : '?'
  return `${mfr}/render?url=${encodeURIComponent(`${download}${sep}direct&mode=render`)}`
}

export function parseFileHistory(raw: string | null): FileRevision[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw) as FileRevision[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
