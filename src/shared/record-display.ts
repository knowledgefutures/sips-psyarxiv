/** How a record's license and language read on its page. */

/** A Creative Commons mark, served from `public/cc/<mark>.svg` (CC's own artwork). */
export type CcMark = 'cc' | 'by' | 'nc' | 'nd' | 'sa' | 'zero'

/**
 * A Creative Commons license from its short name (`CC BY 4.0`, `CC BY-NC-SA 4.0`, `CC0 1.0`):
 * its marks and its human-readable deed. Null for anything else, "No license" included.
 */
export function ccLicense(
  name: string | null | undefined,
): { marks: CcMark[]; deed: string } | null {
  const s = name?.trim() ?? ''
  const zero = /^CC0 (\d+\.\d+)$/i.exec(s)
  if (zero)
    return { marks: ['zero'], deed: `https://creativecommons.org/publicdomain/zero/${zero[1]}/` }
  const cc = /^CC (BY(?:-(?:NC|ND|SA))*) (\d+\.\d+)$/i.exec(s)
  if (!cc) return null
  const parts = cc[1]!.toLowerCase().split('-') as CcMark[]
  return {
    marks: ['cc', ...parts],
    deed: `https://creativecommons.org/licenses/${parts.join('-')}/${cc[2]}/`,
  }
}

let names: Intl.DisplayNames | null | undefined

/** A language code as its English name (`de` → German); the value itself when it is not one. */
export function languageDisplay(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(['en'], { type: 'language' })
    } catch {
      names = null
    }
  }
  try {
    const name = names?.of(code)
    return name && name.toLowerCase() !== code.toLowerCase() ? name : code
  } catch {
    return code
  }
}
