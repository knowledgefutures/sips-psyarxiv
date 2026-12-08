/**
 * D1 refuses a LIKE or GLOB pattern longer than 50 bytes ("LIKE or GLOB pattern too complex"),
 * so a search that pastes a whole title failed outright (Staff → Queue and Decisions,
 * 2026-12-08). The term is cut to its longest start that fits, whole characters only: a title's
 * first 48 bytes still find it, and a shorter term is unchanged.
 */
export const LIKE_MAX_BYTES = 50

const encoder = new TextEncoder()

/** `term` cut at a character boundary to at most `maxBytes` UTF-8 bytes. */
export function fitBytes(term: string, maxBytes: number): string {
  if (encoder.encode(term).length <= maxBytes) return term
  let out = ''
  let used = 0
  for (const ch of term) {
    const n = encoder.encode(ch).length
    if (used + n > maxBytes) break
    out += ch
    used += n
  }
  return out.trimEnd()
}

/** A `%term%` pattern for "contains", within D1's limit. */
export function containsPattern(term: string): string {
  return `%${fitBytes(term, LIKE_MAX_BYTES - 2)}%`
}

/** A `term_v%` pattern (an OSF version id's prefix), within D1's limit. */
export function versionPrefixPattern(term: string): string {
  return `${fitBytes(term, LIKE_MAX_BYTES - 3)}_v%`
}
