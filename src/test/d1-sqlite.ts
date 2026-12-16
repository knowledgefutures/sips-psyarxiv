import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/**
 * Just enough of a D1 binding, over an in-memory node:sqlite database with every migration in
 * src/db/migrations applied, for worker code that talks to `env.DB` to run under vitest.
 * SQLite is what D1 is, so the SQL that runs here is the SQL that runs there; D1's own limits
 * (100 bound parameters, statement size) are not reproduced. `batch` runs in one transaction,
 * as D1's does.
 */
export function createTestD1(): { d1: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:')
  const dir = join(import.meta.dirname, '../db/migrations')
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    for (const stmt of readFileSync(join(dir, file), 'utf8').split('--> statement-breakpoint')) {
      if (stmt.trim()) sqlite.exec(stmt)
    }
  }
  return { d1: d1FromSqlite(sqlite), sqlite }
}

/**
 * The same binding over any node:sqlite database, such as a local copy of an export
 * (tools/redeposit). Plain TypeScript, so Node runs it without a build.
 */
export function d1FromSqlite(sqlite: DatabaseSync): D1Database {
  const toParams = (params: unknown[]): SQLInputValue[] =>
    params.map((p) =>
      p === undefined ? null : typeof p === 'boolean' ? Number(p) : (p as SQLInputValue),
    )

  const returnsRows = (sql: string) =>
    /^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)

  class Statement {
    readonly sql: string
    readonly params: unknown[]

    constructor(sql: string, params: unknown[] = []) {
      this.sql = sql
      this.params = params
    }

    bind(...params: unknown[]): Statement {
      return new Statement(this.sql, params)
    }

    async all() {
      return this.exec()
    }

    exec() {
      if (returnsRows(this.sql)) {
        const results = sqlite.prepare(this.sql).all(...toParams(this.params))
        return { results, success: true, meta: { changes: 0 } }
      }
      const r = sqlite.prepare(this.sql).run(...toParams(this.params))
      return {
        results: [],
        success: true,
        meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) },
      }
    }

    async first(column?: string) {
      const row = sqlite.prepare(this.sql).get(...toParams(this.params)) as
        | Record<string, unknown>
        | undefined
      if (!row) return null
      return column ? row[column] : row
    }

    async run() {
      return this.exec()
    }

    async raw() {
      const stmt = sqlite.prepare(this.sql)
      stmt.setReturnArrays(true)
      return stmt.all(...toParams(this.params))
    }
  }

  const d1 = {
    prepare: (sql: string) => new Statement(sql),
    batch: async (statements: Statement[]) => {
      sqlite.exec('BEGIN')
      try {
        const out = statements.map((s) => s.exec())
        sqlite.exec('COMMIT')
        return out
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
    exec: async (sql: string) => {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  }

  return d1 as unknown as D1Database
}
