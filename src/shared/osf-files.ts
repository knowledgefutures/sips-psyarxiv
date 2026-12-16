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
