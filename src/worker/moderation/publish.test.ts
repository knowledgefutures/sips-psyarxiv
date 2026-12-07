// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { publishSubmission } from './publish'

let sqlite: DatabaseSync
let env: WorkerEnv

beforeEach(() => {
  let db: D1Database
  ;({ d1: db, sqlite } = createTestD1())
  env = { DB: db, DOI_PREFIX: '10.21428' } as unknown as WorkerEnv
  sqlite.exec(`
    INSERT INTO users (id, email, name) VALUES ('u-ada', 'ada@x.org', 'Ada'), ('u-bea', 'Bea@X.org', 'Bea');
    INSERT OR REPLACE INTO licenses (id, name) VALUES ('cc-by', 'CC BY 4.0');
    INSERT INTO subjects (id, name) VALUES ('sub-1', 'Cognition');
    INSERT INTO submissions (id, submitter_id, state, title, abstract, license_id, language,
        file_hash, file_name, tags)
      VALUES ('s1', 'u-ada', 'accepted', 'Paper', 'Abstract.', 'cc-by', 'en', 'h', 'm.pdf', '[]');
    INSERT INTO submission_subjects VALUES ('s1', 'sub-1');
    INSERT INTO submission_authors (id, submission_id, position, name, email, user_id) VALUES
      ('a', 's1', 0, 'Ada', 'ada@x.org', 'u-ada'),
      ('b', 's1', 1, 'Bea', 'bea@x.org', NULL),
      ('c', 's1', 2, 'Cy', 'cy@x.org', NULL);
  `)
})

describe('publishing', () => {
  it("gives an author listed by an account's address a page that is theirs", async () => {
    await publishSubmission(env, 's1')
    const rows = sqlite
      .prepare(
        `SELECT sa.id, sa.user_id AS entry, pe.user_id AS page FROM submission_authors sa
         JOIN people pe ON pe.id = sa.person_id ORDER BY sa.position`,
      )
      .all()
    expect(rows).toEqual([
      { id: 'a', entry: 'u-ada', page: 'u-ada' },
      { id: 'b', entry: 'u-bea', page: 'u-bea' },
      // No account with that address: the page waits for one (coauthors.ts, at sign-in).
      { id: 'c', entry: null, page: null },
    ])
  })
})
