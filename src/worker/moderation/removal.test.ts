// @vitest-environment node
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '~/test/d1-sqlite'

import type { WorkerEnv } from '../env'
import { imageKey } from '../og/card'
import { setStorageForTests } from '../storage'
import { purgeRemoved } from './removal'

afterEach(() => setStorageForTests(undefined))

describe('purging a removed preprint', () => {
  it('deletes its share images with its files, and no one else’s', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source, removed_at, removal_category)
        VALUES ('gone1', 1, 'A title to take down', 'withdrawn', 1, 'native', '2026-11-01 00:00:00', 'legal'),
               ('keep2', 2, 'Another preprint', 'published', 1, 'native', NULL, NULL);
      INSERT INTO preprint_versions (id, preprint_id, version, title, state)
        VALUES ('gone1_v1', 'gone1', 1, 'A title to take down', 'withdrawn'),
               ('keep2_v1', 'keep2', 1, 'Another preprint', 'published');
    `)
    const store = memoryStorage()
    setStorageForTests(store)
    for (const key of [
      imageKey('gone1', 'abc'),
      imageKey('gone1', 'def'),
      imageKey('keep2', 'abc'),
    ])
      await store.put(key, 'png', { contentType: 'image/png' })

    await purgeRemoved({ DB: d1 } as unknown as WorkerEnv, { id: 'gone1' })

    const left = (await store.list({ prefix: 'og/' })).objects.map((o) => o.key)
    expect(left).toEqual([imageKey('keep2', 'abc')])
  })

  it('deletes the bulk file of its year, and the record of its manuscript', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source, removed_at, removal_category, first_posted_at)
        VALUES ('gone1', 1, 'A title to take down', 'withdrawn', 1, 'native', '2026-11-01 00:00:00', 'legal', '2024-03-05 00:00:00');
      INSERT INTO preprint_versions (id, preprint_id, version, title, state, file_hash)
        VALUES ('gone1_v1', 'gone1', 1, 'A title to take down', 'withdrawn', 'aaa');
      INSERT INTO files (hash, size, mime_type) VALUES ('aaa', 3, 'application/pdf'), ('bbb', 3, 'application/pdf');
    `)
    const store = memoryStorage()
    setStorageForTests(store)
    for (const key of [
      'files/aaa',
      'files/bbb',
      'dumps/psyarxiv-2024.jsonl.gz',
      'dumps/psyarxiv-2025.jsonl.gz',
    ])
      await store.put(key, 'x', { contentType: 'application/octet-stream' })

    await purgeRemoved({ DB: d1 } as unknown as WorkerEnv, { id: 'gone1' })

    // The 2024 file held its title, abstract and authors, for anyone to download.
    const dumps = (await store.list({ prefix: 'dumps/' })).objects.map((o) => o.key)
    expect(dumps).toEqual(['dumps/psyarxiv-2025.jsonl.gz'])
    expect((await store.list({ prefix: 'files/' })).objects.map((o) => o.key)).toEqual([
      'files/bbb',
    ])
    // With the row gone, the same bytes uploaded again are stored again (`putFile`).
    expect(sqlite.prepare('SELECT hash FROM files').all()).toEqual([{ hash: 'bbb' }])
  })
})
