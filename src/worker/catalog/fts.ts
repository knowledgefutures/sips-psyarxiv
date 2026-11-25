/**
 * Rebuilding the search index (`preprints_fts`) from the catalog, a slice of `seq` at a time.
 * Accepting a preprint writes its row (moderation/publish.ts); this is for after a database has
 * been loaded from elsewhere (planning: console-deploy-plan.md §6), whose index was left behind.
 * Each row is what publishing writes: title, abstract, authors, tags and subjects, `; `-joined.
 */
import type { WorkerEnv } from '../env'

/**
 * Rows per request. Each row gathers its authors, tags and subjects, and D1 refuses a database
 * that does too much in ten seconds ("D1 DB is overloaded", 2026-11-24 at 2,000): the page pauses
 * between slices and tries a refused one again (routes/staff/data.tsx).
 */
export const FTS_CHUNK = 500

export async function rebuildSearchIndex(
  env: WorkerEnv,
  fromSeq: number,
): Promise<{ indexed: number; next: number | null }> {
  const to = fromSeq + FTS_CHUNK - 1
  const [, inserted, more] = await env.DB.batch([
    env.DB.prepare('DELETE FROM preprints_fts WHERE rowid BETWEEN ? AND ?').bind(fromSeq, to),
    env.DB.prepare(
      `INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
       SELECT p.seq, p.title, p.abstract,
         coalesce((SELECT group_concat(name, '; ') FROM (
           SELECT pe.name FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
           WHERE pa.preprint_id = p.id ORDER BY pa.position)), ''),
         coalesce((SELECT group_concat(value, '; ') FROM json_each(p.tags)), ''),
         coalesce((SELECT group_concat(s.name, '; ') FROM preprint_subjects ps
           JOIN subjects s ON s.id = ps.subject_id WHERE ps.preprint_id = p.id), '')
       FROM preprints p WHERE p.seq BETWEEN ? AND ? AND p.state != 'removed'`,
    ).bind(fromSeq, to),
    env.DB.prepare('SELECT min(seq) AS next FROM preprints WHERE seq > ?').bind(to),
  ])
  const next = (more!.results[0] as { next: number | null } | undefined)?.next ?? null
  return { indexed: inserted!.meta.changes ?? 0, next }
}
