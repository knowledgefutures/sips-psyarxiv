import { describe, expect, it, vi } from 'vitest'

import { readOnly, session } from './db'

const LOST = 'D1_ERROR: Network connection lost.'

/** A D1 binding whose session's statements answer from `results`, one per run, in order. */
function binding(results: (unknown | Error)[]) {
  const runs: string[] = []
  const batched: unknown[][] = []
  const statement = (sql: string) => {
    const stmt = {
      sql,
      bind: () => stmt,
      first: vi.fn(async () => {
        runs.push(sql)
        const r = results.shift()
        if (r instanceof Error) throw r
        return r
      }),
    }
    return stmt
  }
  const s = {
    prepare: (sql: string) => statement(sql),
    batch: vi.fn(async (stmts: unknown[]) => {
      batched.push(stmts)
      return []
    }),
  }
  const DB = { withSession: () => s } as unknown as D1Database
  return { DB, runs, batched }
}

describe('session(): reads tried once more on a transient D1 error', () => {
  it('retries a read that lost its connection, once', async () => {
    const { DB, runs } = binding([new Error(LOST), { n: 1 }])
    const db = session(DB, 'first-primary')
    await expect(db.prepare('SELECT 1 AS n').bind().first()).resolves.toEqual({ n: 1 })
    expect(runs).toHaveLength(2)
  })

  it('gives up after the second failure', async () => {
    const { DB, runs } = binding([new Error(LOST), new Error(LOST)])
    const db = session(DB, 'first-primary')
    await expect(db.prepare('SELECT 1').first()).rejects.toThrow(/connection lost/)
    expect(runs).toHaveLength(2)
  })

  it('never repeats a write', async () => {
    const { DB, runs } = binding([new Error(LOST), {}])
    const db = session(DB, 'first-primary')
    await expect(db.prepare('UPDATE users SET name = ?').bind('x').first()).rejects.toThrow()
    expect(runs).toHaveLength(1)
  })

  it('passes other errors through at once', async () => {
    const { DB, runs } = binding([new Error('D1_ERROR: no such column: x'), {}])
    const db = session(DB, 'first-primary')
    await expect(db.prepare('SELECT x').first()).rejects.toThrow(/no such column/)
    expect(runs).toHaveLength(1)
  })

  it("does not retry D1's overload answer", async () => {
    const { DB, runs } = binding([new Error('D1_ERROR: D1 DB is overloaded.'), {}])
    const db = session(DB, 'first-primary')
    await expect(db.prepare('SELECT 1').first()).rejects.toThrow(/overloaded/)
    expect(runs).toHaveLength(1)
  })

  it('retries a batch of reads, once', async () => {
    const { DB, batched } = binding([])
    let calls = 0
    const s = (
      DB as unknown as { withSession: () => { batch: ReturnType<typeof vi.fn> } }
    ).withSession()
    s.batch.mockImplementation(async (stmts: unknown[]) => {
      batched.push(stmts)
      calls += 1
      if (calls === 1) throw new Error(LOST)
      return [{ results: [] }]
    })
    const db = session(DB, 'first-primary')
    await expect(
      db.batch([db.prepare('SELECT 1'), db.prepare('SELECT 2').bind()]),
    ).resolves.toEqual([{ results: [] }])
    expect(calls).toBe(2)
  })

  it('never repeats a batch that writes', async () => {
    const { DB } = binding([])
    const s = (
      DB as unknown as { withSession: () => { batch: ReturnType<typeof vi.fn> } }
    ).withSession()
    s.batch.mockRejectedValue(new Error(LOST))
    const db = session(DB, 'first-primary')
    await expect(
      db.batch([db.prepare('SELECT 1'), db.prepare('INSERT INTO t VALUES (1)')]),
    ).rejects.toThrow()
    expect(s.batch).toHaveBeenCalledTimes(1)
  })

  it("hands batch D1's own statements", async () => {
    const { DB, batched } = binding([])
    const db = session(DB, 'first-primary')
    const a = db.prepare('INSERT INTO t VALUES (1)')
    const b = db.prepare('SELECT 1').bind()
    await db.batch([a, b])
    const sent = batched[0] as { sql: string }[]
    expect(sent.map((s) => s.sql)).toEqual(['INSERT INTO t VALUES (1)', 'SELECT 1'])
    expect(sent[0]).not.toBe(a)
  })
})

describe('readOnly', () => {
  it('tells reads from writes', () => {
    expect(readOnly('  select * from t')).toBe(true)
    expect(readOnly('WITH x AS (SELECT 1) SELECT * FROM x')).toBe(true)
    expect(readOnly('WITH x AS (SELECT 1) DELETE FROM t WHERE id IN x')).toBe(false)
    expect(readOnly('INSERT INTO t VALUES (1)')).toBe(false)
    expect(readOnly('UPDATE t SET a = 1')).toBe(false)
  })
})
