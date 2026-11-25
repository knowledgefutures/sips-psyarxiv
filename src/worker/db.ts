/** Drizzle handle over the D1 binding. */
import { drizzle } from 'drizzle-orm/d1'

import * as schema from '~/db/schema'

import type { WorkerEnv } from './env'

export const db = (c: { env: WorkerEnv }) => drizzle(c.env.DB, { schema })

export type Db = ReturnType<typeof db>

export type Constraint = 'first-primary' | 'first-unconstrained'

/** Each session's database binding, so a route can start a session of its own (`readReplica`). */
const bindings = new WeakMap<object, D1Database>()

/**
 * A Sessions API session over `binding`. A test's stand-in database has no sessions: it is
 * used as it is.
 */
export function session(binding: D1Database, constraint: Constraint): D1Database {
  if (typeof (binding as Partial<D1Database> | undefined)?.withSession !== 'function')
    return binding
  const s = binding.withSession(constraint) as unknown as D1Database
  bindings.set(s, binding)
  return s
}

/**
 * The catalog through the D1 Sessions API, so a read can be answered by the replica nearest
 * the visitor instead of the primary (in Western Europe since the console made the database,
 * 2026-11-24). `first-unconstrained`: these reads don't need to see a write made a moment ago
 * (the edge cache is already a minute behind). Without read replication enabled on the
 * database every query still goes to the primary, so this is correct either way.
 */
export function readReplica(env: WorkerEnv): WorkerEnv {
  return { ...env, DB: session(bindings.get(env.DB) ?? env.DB, 'first-unconstrained') }
}
