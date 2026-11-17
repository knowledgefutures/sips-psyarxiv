/**
 * `/api/v1/stats` without its `usage`: catalog totals, by year and month, top subjects and
 * licenses. Views and downloads are stored apart (`usage` in aggregates.ts).
 */
export async function computeStats(db: D1Database) {
  const [totals, byYear, monthly, topSubjects, licenses] = await db.batch([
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
      `SELECT CAST(substr(first_posted_at, 1, 4) AS INTEGER) AS year, count(*) AS count
       FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
       GROUP BY year ORDER BY year`,
    ),
    db.prepare(
      `SELECT substr(first_posted_at, 1, 7) AS month, count(*) AS count
       FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
       GROUP BY month ORDER BY month`,
    ),
    db.prepare(
      `SELECT s.id, s.name, count(*) AS count FROM preprint_subjects ps
       JOIN subjects s ON s.id = ps.subject_id JOIN preprints p ON p.id = ps.preprint_id
       WHERE p.state = 'published' AND s.depth = 0 GROUP BY s.id ORDER BY count DESC LIMIT 15`,
    ),
    db.prepare(
      `SELECT l.id, l.short_name AS name, count(*) AS count FROM preprints p
       JOIN licenses l ON l.id = p.license_id WHERE p.state = 'published'
       GROUP BY l.id ORDER BY count DESC`,
    ),
  ])
  return {
    totals: totals!.results[0],
    byYear: byYear!.results,
    monthly: monthly!.results,
    topSubjects: topSubjects!.results,
    licenses: licenses!.results,
  }
}
