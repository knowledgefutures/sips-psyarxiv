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
    INSERT INTO users (id, email, name) VALUES ('u-ada', 'ada@x.org', 'Ada'), ('u-bea', 'Bea@X.org', 'Bea Smith'), ('u-cy', 'lab@x.org', 'Cy Jones');
    INSERT OR REPLACE INTO licenses (id, name) VALUES ('cc-by', 'CC BY 4.0');
    INSERT INTO subjects (id, name) VALUES ('sub-1', 'Cognition');
    INSERT INTO submissions (id, submitter_id, state, title, abstract, license_id, language,
        file_hash, file_name, tags)
      VALUES ('s1', 'u-ada', 'accepted', 'Paper', 'Abstract.', 'cc-by', 'en', 'h', 'm.pdf', '[]');
    INSERT INTO submission_subjects VALUES ('s1', 'sub-1');
    INSERT INTO submission_authors (id, submission_id, position, name, email, user_id) VALUES
      ('a', 's1', 0, 'Ada', 'ada@x.org', 'u-ada'),
      ('b', 's1', 1, 'Bea Smith', 'bea@x.org', NULL),
      ('c', 's1', 2, 'Cy', 'cy@x.org', NULL),
      ('d', 's1', 3, 'Cy Jones', 'lab@x.org', NULL);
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
      { id: 'd', entry: 'u-cy', page: 'u-cy' },
    ])
  })

  it('never makes one person of two authors listed by one address', async () => {
    sqlite.exec(`
      UPDATE submission_authors SET email = 'ada@x.org', name = 'Ada Byron' WHERE id = 'b';
    `)
    await publishSubmission(env, 's1')
    const people = sqlite
      .prepare(
        `SELECT sa.id, sa.user_id AS entry, pe.user_id AS page, pe.name FROM submission_authors sa
         JOIN people pe ON pe.id = sa.person_id WHERE sa.id IN ('a', 'b') ORDER BY sa.position`,
      )
      .all()
    expect(people).toEqual([
      { id: 'a', entry: 'u-ada', page: 'u-ada', name: 'Ada' },
      { id: 'b', entry: null, page: null, name: 'Ada Byron' },
    ])
  })

  it("does not rename an account's person from an entry matched by address", async () => {
    sqlite.exec(`
      INSERT INTO people (id, name, family_name, user_id) VALUES ('pbea', 'Bea Smith', 'Smith', 'u-bea');
      UPDATE submission_authors SET name = 'B. Smith', family_name = 'Smith' WHERE id = 'b';
    `)
    await publishSubmission(env, 's1')
    expect(sqlite.prepare("SELECT person_id FROM submission_authors WHERE id = 'b'").get()).toEqual(
      {
        person_id: 'pbea',
      },
    )
    expect(sqlite.prepare("SELECT name FROM people WHERE id = 'pbea'").get()).toEqual({
      name: 'Bea Smith',
    })
  })

  it("does not rename a co-author's person from the name the submitter typed", async () => {
    // Bea opened the submission (her entry is tied to her account); Ada then retyped her name.
    sqlite.exec(`
      INSERT INTO people (id, name, given_name, family_name, user_id)
        VALUES ('pbea', 'Bea Smith', 'Bea', 'Smith', 'u-bea');
      UPDATE submission_authors SET user_id = 'u-bea', name = 'X. Fraud', family_name = 'Fraud'
        WHERE id = 'b';
    `)
    await publishSubmission(env, 's1')
    expect(sqlite.prepare("SELECT person_id FROM submission_authors WHERE id = 'b'").get()).toEqual(
      { person_id: 'pbea' },
    )
    expect(
      sqlite.prepare("SELECT name, given_name, family_name FROM people WHERE id = 'pbea'").get(),
    ).toEqual({ name: 'Bea Smith', given_name: 'Bea', family_name: 'Smith' })
  })

  it('takes a page by ORCID iD only when the iD on it is verified', async () => {
    const orcid = '0000-0002-1825-0097'
    sqlite.exec(`
      UPDATE users SET orcid = '${orcid}', orcid_verified = 1 WHERE id = 'u-ada';
      UPDATE submission_authors SET orcid = '${orcid}' WHERE id = 'a';
      INSERT INTO people (id, name, orcid, orcid_verified) VALUES
        ('p-typed', 'Someone', '${orcid}', 0), ('p-ada', 'Ada', '${orcid}', 1);
    `)
    await publishSubmission(env, 's1')
    expect(sqlite.prepare("SELECT person_id FROM submission_authors WHERE id = 'a'").get()).toEqual(
      { person_id: 'p-ada' },
    )
    expect(sqlite.prepare("SELECT user_id FROM people WHERE id = 'p-typed'").get()).toEqual({
      user_id: null,
    })
  })

  it("renames the submitter's own person from the submission", async () => {
    sqlite.exec(`
      INSERT INTO people (id, name, user_id) VALUES ('pada', 'A. Lovelace', 'u-ada');
      UPDATE submission_authors SET name = 'Ada Lovelace', given_name = 'Ada',
        family_name = 'Lovelace' WHERE id = 'a';
    `)
    await publishSubmission(env, 's1')
    expect(sqlite.prepare("SELECT name FROM people WHERE id = 'pada'").get()).toEqual({
      name: 'Ada Lovelace',
    })
  })
})
