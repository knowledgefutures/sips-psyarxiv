/**
 * How a withdrawn preprint's title reads wherever it leaves the site: page titles, citation meta,
 * the API, exports and (with the DOI work) Crossref. The stored title stays as the authors gave
 * it; this prefix is added on the way out. bioRxiv has done the same since August 2023, and
 * OpenAlex reads a "Withdrawn:" title as a pulled work (beta feedback #82).
 */
export const WITHDRAWN_PREFIX = 'Withdrawn: '

/** The title as shown for a preprint or version in `state`. Never prefixes twice. */
export function displayTitle(title: string, state: string): string {
  if (state !== 'withdrawn' || /^withdrawn\b/i.test(title.trim())) return title
  return `${WITHDRAWN_PREFIX}${title}`
}

/** A removed preprint's title everywhere the public can see it. */
export const REMOVED_TITLE = 'Removed preprint'
