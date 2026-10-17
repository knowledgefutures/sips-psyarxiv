/** Drizzle handle over the D1 binding. */
import { drizzle } from 'drizzle-orm/d1'

import * as schema from '~/db/schema'

import type { WorkerEnv } from './env'

export const db = (c: { env: WorkerEnv }) => drizzle(c.env.DB, { schema })

export type Db = ReturnType<typeof db>

/**
 * The catalog through the D1 Sessions API, so a read can be answered by the replica nearest
 * the visitor instead of the primary in eastern North America. `first-unconstrained`: these
 * reads don't need to see a write made a moment ago (the edge cache is already a minute
 * behind). Without read replication enabled on the database every query still goes to the
 * primary, so this is correct either way.
 */
export function readReplica(env: WorkerEnv): WorkerEnv {
  return { ...env, DB: env.DB.withSession('first-unconstrained') as unknown as D1Database }
}
