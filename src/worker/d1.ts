/**
 * D1 refuses more than **100 bound parameters** in a single statement.
 *
 * Measured, not assumed: a CNS import of 100 rows succeeds and 101 fails with
 * `Failed query: select ... in (?, ?, ?, …)`. It is not the SQLite variable limit, which is
 * far higher — it is D1's own cap, and it applies to every `?` in the statement, so an
 * `IN (…)` list and a multi-row `INSERT … VALUES` are both subject to it.
 *
 * This is a nasty limit because nothing about it is visible at small scale. Every one of
 * these call sites worked on a five-row test file and a two-author post; they fail on a
 * real 824-row conference export and a twenty-author paper. So any array that comes from a
 * request body, a file or the size of the corpus goes through here first.
 */

export const D1_MAX_BOUND_PARAMS = 100

/** Split into runs of at most `size`. An empty input yields no chunks, not one empty one. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size < 1) throw new Error('chunk size must be at least 1')
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * Chunk values destined for an `IN (…)` list.
 *
 * Deliberately below the cap: an `IN` is nearly always combined with other conditions in
 * the same statement, and each of those binds a parameter too. Ten spare is enough for the
 * `and(eq(...), eq(...))` these queries actually use.
 */
export function inChunks<T>(items: readonly T[]): T[][] {
  return chunk(items, D1_MAX_BOUND_PARAMS - 10)
}

/**
 * Chunk rows for a multi-row insert, given how many columns each row binds.
 *
 * `columnsPerRow` is what Drizzle will actually bind — every column named in the object,
 * not the table's full width. Round down, and never yield a zero-length chunk even when a
 * single row is wider than the cap, because failing on one huge row is clearer than
 * looping forever on it.
 */
export function rowChunks<T>(rows: readonly T[], columnsPerRow: number): T[][] {
  const perChunk = Math.max(1, Math.floor(D1_MAX_BOUND_PARAMS / Math.max(1, columnsPerRow)))
  return chunk(rows, perChunk)
}

/**
 * A JSON array of strings stored in a TEXT column (tags, links, languages), read defensively:
 * an empty, malformed or non-array value is an empty list, and anything but a string is left out.
 */
export function jsonList(s: string | null | undefined): string[] {
  if (!s) return []
  try {
    const v: unknown = JSON.parse(s)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
