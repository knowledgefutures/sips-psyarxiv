/**
 * Keyword suggestions for the submission form (beta feedback #41): keywords on published
 * preprints, most used first, matching what the author has typed.
 *
 * Counting every keyword reads each preprint's tag list (~525,000 rows, ~650 ms), so the count
 * is a stored aggregate (aggregates.ts), and each isolate keeps it for an hour and answers from
 * memory; the route adds the edge cache on top. Only keywords used at least three times are
 * offered, about 12,000.
 */
import { aggregate } from './aggregates'

type Keyword = { keyword: string; count: number }

let loaded: { at: number; list: Keyword[] } | null = null

/** Every keyword used at least three times, most used first, for the stored aggregate. */
export async function keywordCounts(db: D1Database): Promise<Keyword[]> {
  const { results } = await db
    .prepare(
      `SELECT lower(trim(j.value)) AS keyword, count(*) AS count
       FROM preprints p, json_each(p.tags) j
       WHERE p.state = 'published' AND trim(j.value) != ''
       GROUP BY keyword HAVING count >= 3 ORDER BY count DESC`,
    )
    .all<Keyword>()
  return results
}

async function keywords(db: D1Database): Promise<Keyword[]> {
  if (loaded && Date.now() - loaded.at < 3_600_000) return loaded.list
  const list = await aggregate(db, 'keywords', () => keywordCounts(db))
  loaded = { at: Date.now(), list }
  return list
}

/**
 * Up to `limit` keywords where a word starts with `q`: those that start with it first ("mem"
 * gives "memory" before "working memory"), each group most used first.
 */
export async function suggestKeywords(db: D1Database, q: string, limit = 8): Promise<Keyword[]> {
  const needle = q.trim().toLowerCase()
  if (needle.length < 2) return []
  const starts: Keyword[] = []
  const words: Keyword[] = []
  for (const k of await keywords(db)) {
    if (k.keyword.startsWith(needle)) starts.push(k)
    else if (words.length < limit && k.keyword.includes(` ${needle}`)) words.push(k)
    if (starts.length === limit) break
  }
  return [...starts, ...words].slice(0, limit)
}
