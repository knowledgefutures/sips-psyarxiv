/** Beta testing updates: the shape testers and admins read (src/worker/beta-updates.ts). */
import type { BetaUpdateKind } from '~/db/schema'

export interface BetaUpdate {
  id: string
  /** `YYYY-MM-DD`. */
  date: string
  kind: BetaUpdateKind
  title: string
  body: string | null
  /** Names of the testers whose notes it answers, earliest note first. */
  credits: string[]
  /** One of the viewer's own notes is among them. */
  mine: boolean
  /** Admins only: the linked notes. */
  feedbackIds?: string[]
}
