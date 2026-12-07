// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import {
  COAUTHOR_SUBMISSIONS,
  MY_PREPRINTS_WHERE,
  MY_ROLE,
  managesPreprint,
  preprintRole,
  submissionRole,
} from './access'
import { claimAuthorRows, linkAuthorPage, preprintPeople, setPreprintAccess } from './coauthors'

let db: D1Database
let sqlite: DatabaseSync

const ORCID = '0000-0002-1825-0097'
const user = (id: string, orcid: string | null = null) => ({
  id,
  email: `${id}@x.org`,
  orcid,
  orcidVerified: !!orcid,
})

/**
 * Sub `s1`, accepted as preprint `pp001` v1, submitted by ada, listing bea (edit), cy (view)
 * and dee (edit, never signed in). Draft `s2`, ada's, lists bea (edit) and cy (view).
 */
beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  for (const u of ['ada', 'bea', 'cy', 'dee', 'eve'])
    sqlite.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(u, `${u}@x.org`, u)
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, source, submitter_id) VALUES ('pp001', 1, 'P', 'native', 'ada');
    INSERT INTO submissions (id, submitter_id, state, preprint_id, version, submitted_at)
      VALUES ('s1', 'ada', 'accepted', 'pp001', 1, '2026-12-01 10:00:00');
    INSERT INTO submissions (id, submitter_id, state) VALUES ('s2', 'ada', 'draft');
    INSERT INTO submission_authors (id, submission_id, position, name, email, user_id, access) VALUES
      ('a1', 's1', 0, 'Ada', 'ada@x.org', 'ada', 'view'),
      ('a2', 's1', 1, 'Bea', 'bea@x.org', NULL, 'edit'),
      ('a3', 's1', 2, 'Cy', 'cy@x.org', NULL, 'view'),
      ('a4', 's1', 3, 'Dee', 'dee@x.org', NULL, 'edit'),
      ('b1', 's2', 0, 'Ada', 'ada@x.org', 'ada', 'view'),
      ('b2', 's2', 1, 'Bea', 'bea@x.org', NULL, 'edit'),
      ('b3', 's2', 2, 'Cy', 'cy@x.org', NULL, 'view');
  `)
})

describe("co-authors' accounts", () => {
  it('claims rows only for a verified email, and fills an open entry with their ORCID', async () => {
    expect(await claimAuthorRows(db, user('bea', ORCID), false)).toBe(0)
    expect(await submissionRole(db, 'bea', 's2')).toBeNull()
    expect(await claimAuthorRows(db, user('bea', ORCID), true)).toBe(2)
    expect(await claimAuthorRows(db, user('bea', ORCID), true)).toBe(0)
    const rows = sqlite
      .prepare("SELECT id, orcid FROM submission_authors WHERE user_id = 'bea' ORDER BY id")
      .all()
    // The accepted submission's record keeps what was accepted; the draft takes the iD.
    expect(rows).toEqual([
      { id: 'a2', orcid: null },
      { id: 'b2', orcid: ORCID },
    ])
  })

  it('gives editors the submission and viewers only a submitted one', async () => {
    await claimAuthorRows(db, user('bea'), true)
    await claimAuthorRows(db, user('cy'), true)
    expect(await submissionRole(db, 'ada', 's2')).toBe('submitter')
    expect(await submissionRole(db, 'bea', 's2')).toBe('edit')
    expect(await submissionRole(db, 'cy', 's2')).toBeNull()
    expect(await submissionRole(db, 'cy', 's1')).toBe('view')
    expect(await submissionRole(db, 'eve', 's1')).toBeNull()
    const listed = async (u: string) =>
      (await db.prepare(COAUTHOR_SUBMISSIONS).bind(u).all<{ id: string; role: string }>()).results
    expect(await listed('bea')).toEqual(
      expect.arrayContaining([
        { id: 's1', role: 'edit' },
        { id: 's2', role: 'edit' },
      ]),
    )
    expect(await listed('cy')).toEqual([{ id: 's1', role: 'view' }])
  })

  it('carries access to the posted preprint from its latest accepted submission', async () => {
    await claimAuthorRows(db, user('bea'), true)
    await claimAuthorRows(db, user('cy'), true)
    expect(await preprintRole(db, 'ada', 'pp001')).toBe('submitter')
    expect(await preprintRole(db, 'bea', 'pp001')).toBe('write')
    expect(await preprintRole(db, 'cy', 'pp001')).toBe('read')
    expect(await preprintRole(db, 'eve', 'pp001')).toBeNull()
    expect(await managesPreprint(db, 'bea', 'pp001')).toBe(true)
    expect(await managesPreprint(db, 'cy', 'pp001')).toBe(false)
    const mine = async (u: string) =>
      (
        await db
          .prepare(`SELECT p.id, ${MY_ROLE} AS role FROM preprints p WHERE ${MY_PREPRINTS_WHERE}`)
          .bind(u)
          .all<{ id: string; role: string }>()
      ).results
    expect(await mine('cy')).toEqual([{ id: 'pp001', role: 'read' }])
    expect(await mine('eve')).toEqual([])
  })

  it('lets access change later, never the submitter’s, and follows it onto an open version', async () => {
    await claimAuthorRows(db, user('cy'), true)
    sqlite.exec(`
      INSERT INTO submissions (id, submitter_id, state, preprint_id) VALUES ('s3', 'ada', 'draft', 'pp001');
      INSERT INTO submission_authors (id, submission_id, position, name, email, access)
        VALUES ('c3', 's3', 0, 'Cy', 'cy@x.org', 'view');
    `)
    const people = await setPreprintAccess(db, 'pp001', [
      { id: 'a3', access: 'edit' },
      { id: 'a1', access: 'view' },
    ])
    expect(people.map((p) => [p.name, p.access, p.submitter, p.signedIn])).toEqual([
      ['Ada', 'view', true, true],
      ['Bea', 'edit', false, false],
      ['Cy', 'edit', false, true],
      ['Dee', 'edit', false, false],
    ])
    expect(await preprintRole(db, 'cy', 'pp001')).toBe('write')
    expect(sqlite.prepare("SELECT access FROM submission_authors WHERE id = 'c3'").get()).toEqual({
      access: 'edit',
    })
    await expect(setPreprintAccess(db, 'pp001', [{ id: 'b2', access: 'edit' }])).rejects.toThrow(
      /not on the latest version/,
    )
    expect((await preprintPeople(db, 'nope'))?.people).toBeUndefined()
  })
  it("links the author page made before the co-author's account, when it is unambiguous", async () => {
    sqlite.exec(`
      INSERT INTO people (id, name) VALUES ('pb', 'Bea'), ('pc', 'Cy'), ('pd', 'Dee'), ('osf:x', 'X');
      UPDATE submission_authors SET person_id = 'pb' WHERE id = 'a2';
      UPDATE submission_authors SET person_id = 'pc' WHERE id = 'a3';
      UPDATE submission_authors SET person_id = 'osf:x' WHERE id = 'a4';
      -- Another submission lists someone else, by another address, on Cy's page.
      INSERT INTO submissions (id, submitter_id, state) VALUES ('s9', 'eve', 'pending');
      INSERT INTO submission_authors (id, submission_id, position, name, email, person_id, access)
        VALUES ('z1', 's9', 0, 'Cy', 'someone@else.org', 'pc', 'view');
    `)
    const page = (id: string) =>
      sqlite.prepare('SELECT user_id, orcid, orcid_verified FROM people WHERE id = ?').get(id)
    const ORCID2 = '0000-0001-5491-3946'

    // Not before their rows are theirs.
    expect(await linkAuthorPage(db, user('bea', ORCID2))).toBeNull()
    await claimAuthorRows(db, user('bea', ORCID2), true)
    expect(await linkAuthorPage(db, user('bea', ORCID2))).toBe('pb')
    expect(page('pb')).toEqual({ user_id: 'bea', orcid: ORCID2, orcid_verified: 1 })
    expect(await linkAuthorPage(db, user('bea', ORCID2))).toBeNull()

    // Someone else is listed on Cy's page: left for a moderator.
    await claimAuthorRows(db, user('cy'), true)
    expect(await linkAuthorPage(db, user('cy'))).toBeNull()
    expect(page('pc')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })

    // An OSF person is never linked this way.
    await claimAuthorRows(db, user('dee'), true)
    expect(await linkAuthorPage(db, user('dee'))).toBeNull()
  })

  it('links the page without an ORCID iD another page has', async () => {
    sqlite.exec(`
      INSERT INTO people (id, name) VALUES ('pb', 'Bea');
      INSERT INTO people (id, name, orcid, orcid_verified) VALUES ('po', 'Other', '${ORCID}', 1);
      UPDATE submission_authors SET person_id = 'pb' WHERE id = 'a2';
    `)
    await claimAuthorRows(db, user('bea', ORCID), true)
    expect(await linkAuthorPage(db, user('bea', ORCID))).toBe('pb')
    expect(sqlite.prepare("SELECT user_id, orcid FROM people WHERE id = 'pb'").get()).toEqual({
      user_id: 'bea',
      orcid: null,
    })
  })
})
