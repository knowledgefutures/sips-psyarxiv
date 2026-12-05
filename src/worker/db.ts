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
  const s = retryingReads(binding.withSession(constraint) as unknown as D1Database)
  bindings.set(s, binding)
  return s
}

/**
 * D1's answers when a query never reached the database or failed inside it before running:
 * worth one more try for a read. Not "overloaded": that is a ten-second budget, and asking
 * again at once only adds to it.
 */
const TRANSIENT = /Network connection lost|internal error|storage operation exceeded timeout/i

/** A statement that only reads. A `WITH` may end in a write, so it counts only without one. */
export function readOnly(sql: string): boolean {
  if (/^\s*select\b/i.test(sql)) return true
  return /^\s*with\b/i.test(sql) && !/\b(insert|update|delete|replace)\b/i.test(sql)
}

const RETRY_AFTER_MS = 150
const RUNS = new Set(['first', 'all', 'raw', 'run'])

/** The statements behind the wrapped ones, for `batch`, which takes only D1's own. */
const unwrapped = new WeakMap<object, D1PreparedStatement>()
/** Each wrapped statement's SQL, so a batch knows whether it only reads. */
const sqlOf = new WeakMap<object, string>()

/** Run `once`, and on a transient D1 error run it once more after a short wait. */
async function retryOnce<T>(once: () => Promise<T>): Promise<T> {
  try {
    return await once()
  } catch (err) {
    if (!(err instanceof Error) || !TRANSIENT.test(err.message)) throw err
    console.warn(`[d1] read retried after: ${err.message}`)
    await new Promise((r) => setTimeout(r, RETRY_AFTER_MS))
    return once()
  }
}

function retryingStatement(stmt: D1PreparedStatement, sql: string): D1PreparedStatement {
  const wrapped = new Proxy(stmt, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target)
      if (typeof value !== 'function') return value
      const fn = value as (...a: unknown[]) => unknown
      if (prop === 'bind') {
        return (...args: unknown[]) =>
          retryingStatement(fn.apply(target, args) as D1PreparedStatement, sql)
      }
      if (typeof prop === 'string' && RUNS.has(prop) && readOnly(sql)) {
        return (...args: unknown[]) => retryOnce(() => fn.apply(target, args) as Promise<unknown>)
      }
      return fn.bind(target)
    },
  })
  unwrapped.set(wrapped, stmt)
  sqlOf.set(wrapped, sql)
  return wrapped
}

/**
 * A session whose reads are tried once more on a transient D1 error (about 1 in 10,000 requests
 * at launch, in bursts: "Network connection lost", "internal error"). A read is safe to repeat,
 * and so is a batch of reads (the catalog's records, authors, search and stats read that way).
 * A write, or a batch holding one, is left as it is, since one that failed may have been applied.
 */
function retryingReads(db: D1Database): D1Database {
  return new Proxy(db, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target)
      if (typeof value !== 'function') return value
      const fn = value as (...a: unknown[]) => unknown
      if (prop === 'prepare') {
        return (sql: string) => retryingStatement(fn.call(target, sql) as D1PreparedStatement, sql)
      }
      if (prop === 'batch') {
        return (stmts: D1PreparedStatement[]) => {
          const own = stmts.map((s) => unwrapped.get(s) ?? s)
          const send = () => fn.call(target, own) as Promise<unknown>
          const reads = stmts.every((s) => {
            const sql = sqlOf.get(s)
            return sql != null && readOnly(sql)
          })
          return reads ? retryOnce(send) : send()
        }
      }
      return fn.bind(target)
    },
  })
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
