/**
 * Supplementary material a submission links to (beta feedback #159): after the OSF Projects
 * sunset there is no OSF project to hold it, so authors link to where it lives (OSF, Zenodo,
 * GitHub, a journal's site), each link with a label. Data, preregistration, and materials or code
 * keep their own statements; this is everything else.
 */
export const SUPPLEMENT_LABELS = ['Appendix', 'Tables', 'Figures or media', 'Other'] as const
export type SupplementLabel = (typeof SUPPLEMENT_LABELS)[number]

export interface SupplementLink {
  label: SupplementLabel
  url: string
}

export const MAX_SUPPLEMENTS = 20

/** A stored list as the API returns it: well-formed entries only. */
export function readSupplements(raw: unknown): SupplementLink[] {
  let v = raw
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      return []
    }
  }
  if (!Array.isArray(v)) return []
  return v.filter(
    (x): x is SupplementLink =>
      !!x &&
      typeof x === 'object' &&
      typeof (x as SupplementLink).url === 'string' &&
      (SUPPLEMENT_LABELS as readonly string[]).includes((x as SupplementLink).label),
  )
}
