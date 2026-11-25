// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { setStorageForTests } from '../storage'
import { carryCurrentFile } from './new-version'

let db: D1Database
let sqlite: DatabaseSync
const store = memoryStorage()

beforeAll(async () => {
  await store.put('osf/qup53_v1/r2', '%PDF-1.7 corrected later', {
    contentType: 'application/pdf',
  })
  setStorageForTests(store)
})
afterAll(() => setStorageForTests(undefined))

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, source, current_version) VALUES ('qup53', 1, 'Q', 'osf', 1)`,
    )
    .run()
  sqlite
    .prepare(
      `INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id)
       VALUES ('qup53_v1', 'qup53', 1, 'Q', 'qup53_v1')`,
    )
    .run()
  sqlite
    .prepare(
      `INSERT INTO submissions (id, submitter_id, title, abstract) VALUES ('s1', 'u1', 'Q', '')`,
    )
    .run()
})

describe('a correction keeps the manuscript (#76, #134)', () => {
  it("stores an imported version's OSF copy as the draft's file", async () => {
    sqlite
      .prepare(
        `INSERT INTO osf_files (id, preprint_id, osf_version_id, revision, url, status, r2_key,
           file_name, content_type)
         VALUES ('qup53_v1/1', 'qup53', 'qup53_v1', 1, 'x', 'done', 'osf/qup53_v1/r1', 'old.pdf', 'application/pdf'),
                ('qup53_v1/2', 'qup53', 'qup53_v1', 2, 'x', 'done', 'osf/qup53_v1/r2', 'paper.pdf', 'application/pdf')`,
      )
      .run()
    const env = { DB: db } as unknown as WorkerEnv
    expect(await carryCurrentFile(env, 'qup53', 's1', 'u1')).toBe(true)
    const s = sqlite
      .prepare('SELECT file_hash, file_name, file_mime, file_size FROM submissions WHERE id = ?')
      .get('s1') as { file_hash: string; file_name: string; file_mime: string; file_size: number }
    expect(s.file_name).toBe('paper.pdf')
    expect(s.file_mime).toBe('application/pdf')
    expect(s.file_size).toBe('%PDF-1.7 corrected later'.length)
    expect(await store.head(`files/${s.file_hash}`)).not.toBeNull()
  })

  it('carries nothing when there is no copy, so the author uploads', async () => {
    const env = { DB: db } as unknown as WorkerEnv
    expect(await carryCurrentFile(env, 'qup53', 's1', 'u1')).toBe(false)
  })
})
