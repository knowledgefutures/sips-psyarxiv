// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { copyForResubmission, loadMine, requestAppeal } from './appeal'

let db: D1Database
let sqlite: DatabaseSync

const recent = () =>
  new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ')

function rejected(id: string, submitter: string, o: { source?: string; decidedAt?: string } = {}) {
  sqlite
    .prepare(
      `INSERT INTO submissions (id, submitter_id, state, title, abstract, decided_at, source,
         file_hash, file_name)
       VALUES (?, ?, 'rejected', 'A paper', 'Its abstract.', ?, ?, ?, ?)`,
    )
    .run(
      id,
      submitter,
      o.decidedAt ?? recent(),
      o.source ?? 'native',
      o.source === 'osf' ? null : 'h',
      o.source === 'osf' ? null : 'm.pdf',
    )
}

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, orcid) VALUES ('u-ada', 'ada@x.org', 'Ada', '0000-0002-1825-0097')`,
    )
    .run()
  // Ada claimed her OSF account.
  sqlite
    .prepare(`INSERT INTO people (id, name, user_id) VALUES ('osf:ada1', 'Ada L', 'u-ada')`)
    .run()
  sqlite.prepare(`INSERT INTO subjects (id, name) VALUES ('sub-1', 'Cognition')`).run()
})

describe('an author appealing a rejection', () => {
  it('finds their own and their OSF-era submissions, and nobody else’s', async () => {
    rejected('s1', 'u-ada')
    rejected('o1', 'osf:ada1', { source: 'osf' })
    rejected('x1', 'u-bob')
    expect((await loadMine(db, 's1', 'u-ada')).id).toBe('s1')
    expect((await loadMine(db, 'o1', 'u-ada')).source).toBe('osf')
    await expect(loadMine(db, 'x1', 'u-ada')).rejects.toThrow(/No such/)
  })

  it('takes one appeal per decision', async () => {
    rejected('s1', 'u-ada')
    expect(await requestAppeal(db, await loadMine(db, 's1', 'u-ada'))).toBe(true)
    await expect(requestAppeal(db, await loadMine(db, 's1', 'u-ada'))).rejects.toThrow(/appeal/)
    // A new decision clears it, and the next rejection may be appealed again.
    sqlite
      .prepare(`UPDATE submissions SET appeal_state = NULL, decided_at = ? WHERE id = 's1'`)
      .run(recent())
    expect(await requestAppeal(db, await loadMine(db, 's1', 'u-ada'))).toBe(true)
  })

  it('closes after 30 days', async () => {
    rejected('s1', 'u-ada', { decidedAt: '2020-01-01 00:00:00' })
    await expect(requestAppeal(db, await loadMine(db, 's1', 'u-ada'))).rejects.toThrow(/30 days/)
  })
})

describe('submitting a rejected paper again', () => {
  it('starts a draft with its details, authors, subjects and file', async () => {
    rejected('s1', 'u-ada')
    sqlite
      .prepare(
        `INSERT INTO submission_authors (id, submission_id, position, name, email, user_id)
         VALUES ('a1', 's1', 0, 'Ada Lovelace', 'ada@x.org', 'u-ada'), ('a2', 's1', 1, 'Bob', 'bob@x.org', NULL)`,
      )
      .run()
    sqlite.prepare(`INSERT INTO submission_subjects VALUES ('s1', 'sub-1')`).run()
    const id = await copyForResubmission({ DB: db } as unknown as WorkerEnv, 's1', 'u-ada')
    expect(
      sqlite
        .prepare('SELECT state, title, file_hash, preprint_id FROM submissions WHERE id = ?')
        .get(id),
    ).toEqual({ state: 'draft', title: 'A paper', file_hash: 'h', preprint_id: null })
    expect(
      sqlite
        .prepare(
          'SELECT name, user_id FROM submission_authors WHERE submission_id = ? ORDER BY position',
        )
        .all(id),
    ).toEqual([
      { name: 'Ada Lovelace', user_id: 'u-ada' },
      { name: 'Bob', user_id: null },
    ])
    expect(
      sqlite.prepare('SELECT count(*) n FROM submission_subjects WHERE submission_id = ?').get(id),
    ).toEqual({ n: 1 })
  })

  it('ties an OSF-era author entry to the account that claimed it, or starts from the account', async () => {
    rejected('o1', 'osf:ada1', { source: 'osf' })
    sqlite
      .prepare(
        `INSERT INTO submission_authors (id, submission_id, position, name, person_id)
         VALUES ('a1', 'o1', 0, 'Ada L', 'osf:ada1')`,
      )
      .run()
    const id = await copyForResubmission({ DB: db } as unknown as WorkerEnv, 'o1', 'u-ada')
    expect(
      sqlite.prepare('SELECT user_id FROM submission_authors WHERE submission_id = ?').get(id),
    ).toEqual({ user_id: 'u-ada' })

    rejected('o2', 'osf:ada1', { source: 'osf' })
    const id2 = await copyForResubmission({ DB: db } as unknown as WorkerEnv, 'o2', 'u-ada')
    expect(
      sqlite.prepare('SELECT name, email FROM submission_authors WHERE submission_id = ?').get(id2),
    ).toEqual({ name: 'Ada', email: 'ada@x.org' })
  })
})
