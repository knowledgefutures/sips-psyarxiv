import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { FTS_CHUNK, indexPreprint, rebuildSearchIndex } from './fts'

function catalog() {
  const { d1, sqlite } = createTestD1()
  sqlite.exec(`
    INSERT INTO people (id, name) VALUES ('p1', 'Anna van der Berg'), ('p2', 'Ben Okafor');
    INSERT INTO subjects (id, name) VALUES ('s1', 'Cognitive Psychology'), ('s2', 'Memory');
    INSERT INTO preprints (id, seq, title, abstract, tags, state, removed_at, purged_at)
      VALUES ('aaaaa', 1, 'Working memory', 'An abstract', '["span","load"]', 'published', NULL, NULL),
             ('bbbbb', 2, 'Withdrawn study', NULL, '[]', 'withdrawn', NULL, NULL),
             ('ccccc', 3, 'Withdrawn preprint', NULL, '[]', 'withdrawn', '2026-11-01', '2026-11-02'),
             ('ddddd', ${FTS_CHUNK + 5}, 'Far away', NULL, '[]', 'published', NULL, NULL);
    INSERT INTO preprint_authors (preprint_id, person_id, position)
      VALUES ('aaaaa', 'p2', 1), ('aaaaa', 'p1', 0);
    INSERT INTO preprint_subjects (preprint_id, subject_id) VALUES ('aaaaa', 's1'), ('aaaaa', 's2');
    -- A stale row the rebuild must replace.
    INSERT INTO preprints_fts (rowid, title) VALUES (1, 'stale');
  `)
  return { env: { DB: d1 } as unknown as WorkerEnv, sqlite }
}

describe('rebuildSearchIndex', () => {
  it('indexes what publishing indexes, in author order, and skips purged preprints', async () => {
    const { env, sqlite } = catalog()
    const first = await rebuildSearchIndex(env, 0)
    expect(first).toEqual({ indexed: 2, next: FTS_CHUNK + 5 })
    const row = sqlite
      .prepare('SELECT title, abstract, author, tag, subject FROM preprints_fts WHERE rowid = 1')
      .get()
    expect(row).toEqual({
      title: 'Working memory',
      abstract: 'An abstract',
      author: 'Anna van der Berg; Ben Okafor',
      tag: 'span; load',
      subject: 'Cognitive Psychology; Memory',
    })
    expect(sqlite.prepare('SELECT rowid FROM preprints_fts WHERE rowid = 3').get()).toBeUndefined()

    const second = await rebuildSearchIndex(env, first.next!)
    expect(second).toEqual({ indexed: 1, next: null })
    const hits = sqlite
      .prepare(`SELECT rowid FROM preprints_fts WHERE preprints_fts MATCH 'berg' ORDER BY rowid`)
      .all()
    expect(hits).toEqual([{ rowid: 1 }])
  })

  it('can run again without doubling rows', async () => {
    const { env, sqlite } = catalog()
    await rebuildSearchIndex(env, 0)
    await rebuildSearchIndex(env, 0)
    expect(sqlite.prepare('SELECT count(*) AS n FROM preprints_fts').get()).toEqual({ n: 2 })
  })
})

describe('indexPreprint', () => {
  it('writes one preprint the way the rebuild does, reading the batch before it', async () => {
    const { env, sqlite } = catalog()
    await env.DB.batch([
      env.DB.prepare(`UPDATE preprints SET tags = '["recall"]' WHERE id = 'aaaaa'`),
      ...indexPreprint(env.DB, 'aaaaa'),
    ])
    expect(
      sqlite.prepare('SELECT title, author, tag FROM preprints_fts WHERE rowid = 1').all(),
    ).toEqual([{ title: 'Working memory', author: 'Anna van der Berg; Ben Okafor', tag: 'recall' }])
  })

  it('leaves a purged preprint out', async () => {
    const { env, sqlite } = catalog()
    await env.DB.batch(indexPreprint(env.DB, 'ccccc'))
    expect(sqlite.prepare('SELECT rowid FROM preprints_fts WHERE rowid = 3').get()).toBeUndefined()
  })
})
