/**
 * The append-only log (schema `events`). Every decision, flag, comment and reply goes through
 * here, so the timeline on each moderation screen and the enduring record (crum M16) are the
 * same rows.
 */
import * as schema from '~/db/schema'

import type { Db } from './db'

export interface EventInput {
  entityType: schema.EventEntity
  entityId: string
  actorId: string | null
  kind: string
  fromState?: string | null
  toState?: string | null
  /** Went to the authors. */
  publicMessage?: string | null
  /** Moderators only. */
  privateNote?: string | null
  data?: Record<string, unknown> | null
}

export async function logEvent(d: Db, e: EventInput): Promise<void> {
  await d.insert(schema.events).values({
    entityType: e.entityType,
    entityId: e.entityId,
    actorId: e.actorId,
    kind: e.kind,
    fromState: e.fromState ?? null,
    toState: e.toState ?? null,
    publicMessage: e.publicMessage ?? null,
    privateNote: e.privateNote ?? null,
    data: e.data ?? null,
  })
}
