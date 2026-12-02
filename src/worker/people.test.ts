import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import { listPeople, peopleCsv, safeCsvCell } from './people'

let db: D1Database
let sqlite: DatabaseSync

function user(id: string, name: string, role: string, lastSeen: string | null) {
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, role, orcid, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '2026-11-01 10:00:00')`,
    )
    .run(id, `${id}@x.org`, name, role, id === 'ada' ? '0000-0002-1825-0097' : null, lastSeen)
}

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  user('ada', 'Ada Lovelace', 'admin', '2026-12-01 09:00:00')
  user('bob', 'Bob, Jr.', 'author', '2026-12-02 09:00:00')
  user('eve', '=HYPERLINK("http://x")', 'author', '2026-11-30 09:00:00')
  user('new', 'New Moderator', 'moderator', null)
})

describe('listPeople', () => {
  it('counts everyone and those who have signed in', async () => {
    const r = await listPeople(db, {}, 500)
    expect(r.total).toBe(4)
    expect(r.signedIn).toBe(3)
    expect(r.rows.map((u) => u.id)).toEqual(['ada', 'new', 'eve', 'bob'])
  })

  it('applies the role and text filters', async () => {
    expect((await listPeople(db, { role: 'author' }, 500)).rows.map((u) => u.id)).toEqual([
      'eve',
      'bob',
    ])
    expect((await listPeople(db, { q: 'love' }, 500)).rows.map((u) => u.id)).toEqual(['ada'])
    // An unknown role is ignored rather than matching nothing.
    expect((await listPeople(db, { role: 'nope' }, 500)).total).toBe(4)
  })
})

describe('peopleCsv', () => {
  it('writes a header and one row per person, quoted and formula-safe', async () => {
    const { rows } = await listPeople(db, { role: 'author' }, 500)
    const lines = peopleCsv(rows).trimEnd().split('\r\n')
    expect(lines[0]).toBe('name,email,role,status,orcid,joined,last_seen,submissions')
    expect(lines[1]).toBe(
      `"'=HYPERLINK(""http://x"")",eve@x.org,author,active,,2026-11-01,2026-11-30,0`,
    )
    expect(lines[2]).toBe('"Bob, Jr.",bob@x.org,author,active,,2026-11-01,2026-12-02,0')
  })

  it('guards each formula lead character', () => {
    for (const lead of ['=', '+', '-', '@', '\t']) {
      expect(safeCsvCell(`${lead}1`).replace(/^"/, '')).toMatch(/^'/)
    }
    expect(safeCsvCell('0000-0002-1825-0097')).toBe('0000-0002-1825-0097')
    expect(safeCsvCell(null)).toBe('')
  })
})
