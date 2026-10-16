/**
 * ORCID iDs: `0000-0002-1825-0097`. The last character is an ISO 7064 11,2 check digit (0–9 or
 * X), so a typo is caught before we ever ask ORCID.
 */

export function normalizeOrcid(raw: string): string | null {
  const digits = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?orcid\.org\//i, '')
    .replace(/[^0-9Xx]/g, '')
    .toUpperCase()
  if (digits.length !== 16) return null
  const id = digits.match(/.{4}/g)!.join('-')
  return isValidOrcid(id) ? id : null
}

export function isValidOrcid(id: string): boolean {
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) return false
  const base = id.replace(/-/g, '')
  let total = 0
  for (const ch of base.slice(0, 15)) total = (total + Number(ch)) * 2
  const check = (12 - (total % 11)) % 11
  const expected = check === 10 ? 'X' : String(check)
  return base[15] === expected
}

export const orcidUrl = (id: string) => `https://orcid.org/${id}`
