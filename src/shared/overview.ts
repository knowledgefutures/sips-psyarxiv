/**
 * The staff overview's moderation-over-time series, shared by the Worker (which builds it) and
 * the overview page (which charts it and sums it over the chosen range).
 */
export type TrendUnit = 'day' | 'week' | 'month'

export interface TrendRow {
  /** `YYYY-MM-DD` (a day, or the Monday a week starts) or `YYYY-MM`. */
  period: string
  submitted: number
  accepted: number
  /** Revisions requested; only made here, OSF had no such decision. */
  revisions: number
  rejected: number
  /** Declined, no resubmission; only made here. */
  declined: number
  /** Median hours from submission to decision, for decisions that period. */
  medianHours: number | null
  /** Moderators who made at least one decision that period. */
  moderators: number
}

export interface MedianInput {
  value: number
  weight: number
}

/** The median of values that each count `weight` times. Null when there are none. */
export function weightedMedian(xs: MedianInput[]): number | null {
  const items = xs.filter((x) => x.weight > 0 && Number.isFinite(x.value))
  if (!items.length) return null
  items.sort((a, b) => a.value - b.value)
  const total = items.reduce((s, x) => s + x.weight, 0)
  let seen = 0
  for (const x of items) {
    seen += x.weight
    if (seen >= total / 2) return x.value
  }
  return items[items.length - 1]!.value
}
