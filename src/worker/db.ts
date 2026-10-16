/** Drizzle handle over the D1 binding. */
import { drizzle } from 'drizzle-orm/d1'

import * as schema from '~/db/schema'

import type { WorkerEnv } from './env'

export const db = (c: { env: WorkerEnv }) => drizzle(c.env.DB, { schema })

export type Db = ReturnType<typeof db>
