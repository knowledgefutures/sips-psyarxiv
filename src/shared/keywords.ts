/**
 * Keywords (a preprint's, a news post's tags) as the forms and the API take them: the same
 * cleaning on both sides, so what the form shows is what is stored.
 */

/** Trimmed, inner spaces collapsed, without empty entries or repeats (ignoring case), in order. */
export function cleanKeywords(list: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const k of list) {
    const t = k.trim().replace(/\s+/g, ' ')
    const key = t.toLowerCase()
    if (!t || seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

/** Keywords typed on one line, separated by commas or semicolons. */
export function splitKeywords(s: string): string[] {
  return cleanKeywords(s.split(/[,;]/))
}
