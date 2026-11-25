// Given and family names: "Family, Given" is certain; "Given Family" is a guess the author checks.

export interface NameParts {
  givenName: string | null
  familyName: string
}

export interface SplitName extends NameParts {
  /** True when the split is a guess from word order, which the author should check. */
  guessed: boolean
}

/** Lowercase words that belong to the family name when they come before it. */
const PARTICLES = new Set([
  'van',
  'vd',
  'v.d.',
  'von',
  'der',
  'den',
  'het',
  "'t",
  'de',
  'del',
  'della',
  'delle',
  'dello',
  'dei',
  'degli',
  'di',
  'da',
  'das',
  'do',
  'dos',
  'du',
  'des',
  'la',
  'le',
  'lo',
  'las',
  'los',
  'ter',
  'ten',
  'te',
  'zu',
  'zum',
  'zur',
  'af',
  'av',
  'bin',
  'binti',
  'bint',
  'ibn',
  'ben',
  'al',
  'el',
])

const SUFFIXES = new Set([
  'jr',
  'jr.',
  'jnr',
  'jnr.',
  'sr',
  'sr.',
  'snr',
  'snr.',
  'ii',
  'iii',
  'iv',
])

const isSuffix = (w: string) => SUFFIXES.has(w.toLowerCase())
const isParticle = (w: string) => PARTICLES.has(w.toLowerCase())
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Splits one full name into given and family names; null when there is no name. */
export function splitFullName(full: string): SplitName | null {
  const name = clean(full)
  if (!name) return null

  if (name.includes(',')) {
    const parts = name.split(',').map(clean).filter(Boolean)
    const suffixes: string[] = []
    while (parts.length > 1 && isSuffix(parts[parts.length - 1]!)) suffixes.unshift(parts.pop()!)
    if (parts.length >= 2) {
      // "van der Berg, Anna" or "King, Martin Luther, Jr."
      const [family, ...given] = parts
      return {
        givenName: given.join(' ') || null,
        familyName: [family, ...suffixes].join(' '),
        guessed: false,
      }
    }
    // "Martin Luther King, Jr.": word order, with the suffix after a comma.
    const split = splitWords(parts[0] ?? '')
    return { ...split, familyName: [split.familyName, ...suffixes].join(' ') }
  }
  return splitWords(name)
}

function splitWords(name: string): SplitName {
  const words = name.split(' ').filter(Boolean)
  const suffixes: string[] = []
  while (words.length > 2 && isSuffix(words[words.length - 1]!)) suffixes.unshift(words.pop()!)
  if (words.length === 1) {
    return { givenName: null, familyName: [words[0]!, ...suffixes].join(' '), guessed: false }
  }
  // The last word and the particles before it, never the first word.
  let start = words.length - 1
  while (start > 1 && isParticle(words[start - 1]!)) start--
  return {
    givenName: words.slice(0, start).join(' '),
    familyName: [...words.slice(start), ...suffixes].join(' '),
    guessed: true,
  }
}

/** The name as the site shows it: given names, then the family name. */
export function joinName(
  givenName: string | null | undefined,
  familyName: string | null | undefined,
) {
  return [givenName, familyName]
    .map((s) => clean(s ?? ''))
    .filter(Boolean)
    .join(' ')
}

/** Stored parts when there are any, else the split of the full name. */
export function nameParts(a: {
  name: string
  givenName?: string | null | undefined
  familyName?: string | null | undefined
}): NameParts {
  const family = clean(a.familyName ?? '')
  if (family) return { givenName: clean(a.givenName ?? '') || null, familyName: family }
  const split = splitFullName(a.name)
  return split
    ? { givenName: split.givenName, familyName: split.familyName }
    : { givenName: null, familyName: clean(a.name) }
}

/** "van der Berg, Anna": family name first, as reference managers expect. */
export function familyFirst(a: Parameters<typeof nameParts>[0]): string {
  const { givenName, familyName } = nameParts(a)
  return givenName ? `${familyName}, ${givenName}` : familyName
}
