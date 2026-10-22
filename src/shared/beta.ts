/** Beta testing updates: the shape testers and admins read (src/worker/beta-updates.ts). */
import type { BetaUpdateKind } from '~/db/schema'

export interface BetaUpdate {
  id: string
  /** ISO UTC timestamp; shown as a day in the reader's time zone. */
  date: string
  kind: BetaUpdateKind
  title: string
  body: string | null
  /** Where on the site it applies, in words, and a link there. */
  place: string | null
  path: string | null
  /** Names of the testers whose notes it answers, earliest note first. */
  credits: string[]
  /** One of the viewer's own notes is among them. */
  mine: boolean
  /** Admins only: the linked notes. */
  feedbackIds?: string[]
}
