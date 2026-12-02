/**
 * `/api/v1/stats` without its `usage`: catalog totals, series by year and month, subjects and
 * licenses. Views and downloads are stored apart (`usage` in aggregates.ts).
 *
 * Computed by the cron from a replica and stored (aggregates.ts), never while a reader waits:
 * the subjects by year read every subject tag of every published preprint (about 1.7M D1 rows
 * and 2 s on the full catalog, 2026-12-02).
 */

/** How a preprint answered one of the open science statements. */
export interface StatementCounts {
  available: number
  no: number
  notApplicable: number
  /** Not asked (OSF added the statements in 2020) or left blank. */
  unanswered: number
}

export interface YearRow {
  year: number
  /** Published preprints first posted that year. */
  count: number
  /** Of them, those later linked to a journal article (a publication DOI). */
  withPublicationDoi: number
  /** Of them, those with more than one version. */
  revised: number
  data: StatementCounts
  prereg: StatementCounts
}

export interface SubjectsByYear {
  /** The top two levels of the taxonomy, each top-level subject followed by those under it. */
  subjects: { id: string; name: string; parentId: string | null; depth: number; count: number }[]
  years: number[]
  /** Per subject, its preprints in each of `years`, a preprint counted under a subject when it
   * is filed under it or anything beneath it. */
  counts: Record<string, number[]>
}

export interface LicenseYears {
  /** Licenses in use, most used first; `null` is a preprint with none recorded. */
  licenses: { id: string | null; name: string }[]
  years: number[]
  /** Per license id (`none` for null), its preprints in each of `years`. */
  counts: Record<string, number[]>
}

const statement = (col: string, prefix: string) => `
  sum(${col} = 'available') AS ${prefix}Available,
  sum(${col} = 'no') AS ${prefix}No,
  sum(${col} = 'not_applicable') AS ${prefix}NotApplicable,
  sum(${col} IS NULL OR ${col} NOT IN ('available', 'no', 'not_applicable')) AS ${prefix}Unanswered`

type RawYear = Record<string, number>

const pick = (r: RawYear, p: string): StatementCounts => ({
  available: r[`${p}Available`] ?? 0,
  no: r[`${p}No`] ?? 0,
  notApplicable: r[`${p}NotApplicable`] ?? 0,
  unanswered: r[`${p}Unanswered`] ?? 0,
})

export async function computeStats(db: D1Database) {
  const [totals, byYear, monthly, subjects, subjectYears, licenses, licenseYears] =
    await db.batch([
      db.prepare(
        `SELECT
           sum(state = 'published') AS published,
           sum(state = 'withdrawn') AS withdrawn,
           sum(data_status = 'available' AND state = 'published') AS withData,
           sum(prereg_status = 'available' AND state = 'published') AS withPrereg,
           sum(publication_doi IS NOT NULL AND state = 'published') AS withPublicationDoi,
           sum(state = 'published' AND first_posted_at >= date('now', '-1 year')) AS pastYear,
           (SELECT count(*) FROM people) AS authors,
           min(first_posted_at) AS firstPosted, max(version_posted_at) AS lastPosted
         FROM preprints`,
      ),
      db.prepare(
        `SELECT CAST(substr(first_posted_at, 1, 4) AS INTEGER) AS year, count(*) AS count,
           sum(publication_doi IS NOT NULL) AS withPublicationDoi,
           sum(current_version > 1) AS revised,
           ${statement('data_status', 'data')},
           ${statement('prereg_status', 'prereg')}
         FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
         GROUP BY year ORDER BY year`,
      ),
      db.prepare(
        `SELECT substr(first_posted_at, 1, 7) AS month, count(*) AS count
         FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
         GROUP BY month ORDER BY month`,
      ),
      db.prepare(
        `SELECT id, name, parent_id AS parentId, depth FROM subjects WHERE depth <= 1
         ORDER BY depth, name`,
      ),
      // Each tag stands for its subject and the ones above it, up to the second level; UNION
      // counts a preprint once under a subject however many of its tags fall beneath it.
      db.prepare(
        `WITH tags AS (
           SELECT ps.preprint_id AS pid, CAST(substr(p.first_posted_at, 1, 4) AS INTEGER) AS year,
             CASE s.depth WHEN 0 THEN s.id WHEN 1 THEN s.parent_id ELSE up.parent_id END AS top,
             CASE s.depth WHEN 0 THEN NULL WHEN 1 THEN s.id ELSE s.parent_id END AS mid
           FROM preprint_subjects ps
           JOIN preprints p ON p.id = ps.preprint_id
           JOIN subjects s ON s.id = ps.subject_id
           LEFT JOIN subjects up ON up.id = s.parent_id
           WHERE p.state = 'published' AND p.first_posted_at IS NOT NULL
         ), anc AS (
           SELECT pid, year, top AS subject FROM tags WHERE top IS NOT NULL
           UNION SELECT pid, year, mid FROM tags WHERE mid IS NOT NULL
         )
         SELECT subject AS id, year, count(*) AS count FROM anc GROUP BY subject, year`,
      ),
      db.prepare(
        `SELECT l.id, l.short_name AS name, count(*) AS count FROM preprints p
         JOIN licenses l ON l.id = p.license_id WHERE p.state = 'published'
         GROUP BY l.id ORDER BY count DESC`,
      ),
      db.prepare(
        `SELECT l.id, coalesce(l.short_name, l.name) AS name,
           CAST(substr(p.first_posted_at, 1, 4) AS INTEGER) AS year, count(*) AS count
         FROM preprints p LEFT JOIN licenses l ON l.id = p.license_id
         WHERE p.state = 'published' AND p.first_posted_at IS NOT NULL
         GROUP BY l.id, year`,
      ),
    ])

  const years = (byYear!.results as RawYear[]).map((r) => r['year']!)
  const yearIndex = new Map(years.map((y, i) => [y, i]))

  const bySubject = new Map<string, number[]>()
  for (const r of subjectYears!.results as { id: string; year: number; count: number }[]) {
    const i = yearIndex.get(r.year)
    if (i === undefined) continue
    const row = bySubject.get(r.id) ?? years.map(() => 0)
    row[i] = r.count
    bySubject.set(r.id, row)
  }
  const sum = (xs: number[] | undefined) => (xs ?? []).reduce((a, b) => a + b, 0)
  const subjectRows = (
    subjects!.results as { id: string; name: string; parentId: string | null; depth: number }[]
  ).map((s) => ({ ...s, count: sum(bySubject.get(s.id)) }))
  // Each top-level subject, then the subjects under it, alphabetically: not ranked by size.
  const ordered = subjectRows
    .filter((s) => s.depth === 0)
    .flatMap((top) => [top, ...subjectRows.filter((s) => s.parentId === top.id)])
    .filter((s) => s.count > 0)

  const licenseRows = licenseYears!.results as {
    id: string | null
    name: string | null
    year: number
    count: number
  }[]
  const licenseCounts = new Map<string, number[]>()
  const licenseNames = new Map<string, { id: string | null; name: string }>()
  for (const r of licenseRows) {
    const key = r.id ?? 'none'
    const i = yearIndex.get(r.year)
    if (i === undefined) continue
    const row = licenseCounts.get(key) ?? years.map(() => 0)
    row[i] = r.count
    licenseCounts.set(key, row)
    licenseNames.set(key, { id: r.id, name: r.id ? (r.name ?? r.id) : 'Not recorded' })
  }
  // Most used first; none recorded always last.
  const licenseOrder = [...licenseCounts.keys()].sort(
    (a, b) =>
      Number(a === 'none') - Number(b === 'none') ||
      sum(licenseCounts.get(b)) - sum(licenseCounts.get(a)) ||
      a.localeCompare(b),
  )

  const topSubjects = ordered
    .filter((s) => s.depth === 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15)
    .map(({ id, name, count }) => ({ id, name, count }))

  return {
    totals: totals!.results[0],
    byYear: (byYear!.results as RawYear[]).map(
      (r): YearRow => ({
        year: r['year']!,
        count: r['count']!,
        withPublicationDoi: r['withPublicationDoi'] ?? 0,
        revised: r['revised'] ?? 0,
        data: pick(r, 'data'),
        prereg: pick(r, 'prereg'),
      }),
    ),
    monthly: monthly!.results,
    /** Kept for API clients; the page uses `subjectsByYear`. */
    topSubjects,
    subjectsByYear: {
      subjects: ordered,
      years,
      counts: Object.fromEntries(ordered.map((s) => [s.id, bySubject.get(s.id)!])),
    } satisfies SubjectsByYear,
    licenses: licenses!.results,
    licensesByYear: {
      licenses: licenseOrder.map((k) => licenseNames.get(k)!),
      years,
      counts: Object.fromEntries(licenseCounts),
    } satisfies LicenseYears,
  }
}

/**
 * A stored `stats` computed before `subjectsByYear` and the other series were added: the page
 * needs them, so it is recomputed rather than served until the cron gets to it.
 */
export function isCurrentStats(v: unknown): boolean {
  return !!v && typeof v === 'object' && 'subjectsByYear' in v && 'licensesByYear' in v
}
