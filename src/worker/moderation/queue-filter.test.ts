import { describe, expect, it } from 'vitest'

import { createTestD1 } from '~/test/d1-sqlite'

import { nextInQueue, queueFilterFrom, queueIdsQuery } from './queue-filter'

/**
 * Five pending submissions, oldest first: a (1 author), b (3, flagged), c (2, a new version),
 * d (4), e (1, a new version); f was decided already.
 */
function seed() {
  const { d1, sqlite } = createTestD1()
  sqlite.exec(`
    INSERT INTO submissions (id, preprint_id, submitter_id, state, title, submitted_at) VALUES
      ('a', NULL, 'u1', 'pending', 'Alpha', '2026-12-01 10:00:00'),
      ('b', NULL, 'u2', 'pending', 'Beta', '2026-12-01 11:00:00'),
      ('c', 'p1', 'u3', 'pending', 'Gamma', '2026-12-01 12:00:00'),
      ('d', NULL, 'u4', 'pending', 'Delta', '2026-12-01 13:00:00'),
      ('e', 'p2', 'u5', 'pending', 'Epsilon', '2026-12-01 14:00:00'),
      ('f', NULL, 'u6', 'accepted', 'Zeta', '2026-12-01 09:00:00');
    INSERT INTO submission_flags (id, submission_id, kind, created_by) VALUES ('fl1', 'b', 'tricky', 'm1');
    INSERT INTO submission_authors (id, submission_id, position, name) VALUES
      ('a1', 'a', 0, 'A'),
      ('b1', 'b', 0, 'B'), ('b2', 'b', 1, 'B2'), ('b3', 'b', 2, 'B3'),
      ('c1', 'c', 0, 'C'), ('c2', 'c', 1, 'C2'),
      ('d1', 'd', 0, 'D'), ('d2', 'd', 1, 'D2'), ('d3', 'd', 2, 'D3'), ('d4', 'd', 3, 'D4'),
      ('e1', 'e', 0, 'E');
  `)
  return d1
}

type Row = { id: string; claimedBy: string | null; claimedAt: string | null; inList: number }

async function ids(params: Record<string, string>, current: string) {
  const d1 = seed()
  const { results } = await queueIdsQuery(d1, queueFilterFrom(params), current).all<Row>()
  return results
}

const live = () => true

describe('the list a review follows', () => {
  it('is the whole queue, oldest first, by default', async () => {
    const rows = await ids({}, 'a')
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('keeps to a tab: Unflagged leaves out the flagged one', async () => {
    const rows = await ids({ unflagged: '1' }, 'a')
    expect(rows.map((r) => r.id)).toEqual(['a', 'c', 'd', 'e'])
    expect(nextInQueue(rows, 'a', 'm1', live)).toBe('c')
  })

  it('keeps to New versions', async () => {
    const rows = await ids({ type: 'version' }, 'c')
    expect(rows.map((r) => r.id)).toEqual(['c', 'e'])
    expect(nextInQueue(rows, 'c', 'm1', live)).toBe('e')
  })

  it('keeps to the sort: most authors first', async () => {
    const rows = await ids({ sort: 'authors_desc' }, 'd')
    expect(rows.map((r) => r.id)).toEqual(['d', 'b', 'c', 'a', 'e'])
    expect(nextInQueue(rows, 'd', 'm1', live)).toBe('b')
  })

  it('holds a decided submission in its place, outside the list', async () => {
    const rows = await ids({}, 'f')
    expect(rows.map((r) => [r.id, r.inList])).toEqual([
      ['f', 0],
      ['a', 1],
      ['b', 1],
      ['c', 1],
      ['d', 1],
      ['e', 1],
    ])
    expect(nextInQueue(rows, 'f', 'm1', live)).toBe('a')
  })
})

describe('nextInQueue', () => {
  const row = (id: string, claimedBy: string | null = null) => ({
    id,
    claimedBy,
    claimedAt: claimedBy ? '2026-12-06 10:00:00' : null,
  })

  it('goes on from the current one, not from the top', () => {
    expect(nextInQueue([row('a'), row('b'), row('c')], 'b', 'me', live)).toBe('c')
  })

  it('skips what someone else is working on', () => {
    expect(nextInQueue([row('a'), row('b', 'other'), row('c')], 'a', 'me', live)).toBe('c')
    expect(nextInQueue([row('a'), row('b', 'me'), row('c')], 'a', 'me', live)).toBe('b')
  })

  it('goes round to the top at the end of the list', () => {
    expect(nextInQueue([row('a'), row('b'), row('c')], 'c', 'me', live)).toBe('a')
  })

  it('takes a claimed one when nothing else is left, and null when the list is empty', () => {
    expect(nextInQueue([row('a'), row('b', 'other')], 'a', 'me', live)).toBe('b')
    expect(nextInQueue([row('a')], 'a', 'me', live)).toBeNull()
  })
})
