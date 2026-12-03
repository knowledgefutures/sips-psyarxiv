/**
 * The search index (`preprints_fts`): one row per preprint, keyed by `seq`, holding its title,
 * abstract, authors, keywords and subjects (`; `-joined). Every write builds the row the same
 * way, from the catalog tables: `indexPreprint` after a change to one preprint, in the same
 * batch as the change, and `rebuildSearchIndex` for a slice of `seq` after a database has been
 * loaded from elsewhere.
 */
import type { WorkerEnv } from '../env'

/**
 * Rows per request. Each row gathers its authors, tags and subjects, and D1 refuses a database
 * that does too much in ten seconds ("D1 DB is overloaded", 2026-11-24 at 2,000): the page pauses
 * between slices and tries a refused one again (routes/staff/data.tsx).
 */
export const FTS_CHUNK = 500

/** The index rows for the preprints `where` selects (with its own parameters). */
function insertRows(where: string): string {
  return `INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
    SELECT p.seq, p.title, p.abstract,
      coalesce((SELECT group_concat(name, '; ') FROM (
        SELECT pe.name FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
        WHERE pa.preprint_id = p.id ORDER BY pa.position)), ''),
      coalesce((SELECT group_concat(value, '; ') FROM json_each(p.tags)), ''),
      coalesce((SELECT group_concat(s.name, '; ') FROM preprint_subjects ps
        JOIN subjects s ON s.id = ps.subject_id WHERE ps.preprint_id = p.id), '')
    FROM preprints p WHERE ${where} AND p.purged_at IS NULL`
}

/**
 * Statements that rewrite one preprint's index row from the tables. Put them at the end of the
 * batch that changes the preprint, its authors, keywords or subjects: a batch runs in order, so
 * they read what the statements before them wrote.
 */
export function indexPreprint(db: D1Database, preprintId: string): D1PreparedStatement[] {
  return [
    db
      .prepare('DELETE FROM preprints_fts WHERE rowid = (SELECT seq FROM preprints WHERE id = ?)')
      .bind(preprintId),
    db.prepare(insertRows('p.id = ?')).bind(preprintId),
  ]
}

export async function rebuildSearchIndex(
  env: WorkerEnv,
  fromSeq: number,
): Promise<{ indexed: number; next: number | null }> {
  const to = fromSeq + FTS_CHUNK - 1
  const [, inserted, more] = await env.DB.batch([
    env.DB.prepare('DELETE FROM preprints_fts WHERE rowid BETWEEN ? AND ?').bind(fromSeq, to),
    env.DB.prepare(insertRows('p.seq BETWEEN ? AND ?')).bind(fromSeq, to),
    env.DB.prepare('SELECT min(seq) AS next FROM preprints WHERE seq > ?').bind(to),
  ])
  const next = (more!.results[0] as { next: number | null } | undefined)?.next ?? null
  return { indexed: inserted!.meta.changes ?? 0, next }
}
