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
import {
  adoptPeople,
  claimAuthorRows,
  preprintPeople,
  samePerson,
  setPreprintAccess,
} from './coauthors'

let db: D1Database
let sqlite: DatabaseSync

const ORCID = '0000-0002-1825-0097'
const user = (id: string, orcid: string | null = null) => ({
  id,
  email: `${id}@x.org`,
  orcid,
  orcidVerified: !!orcid,
  name: id[0]!.toUpperCase() + id.slice(1),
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
  describe('adopting the people publishing made for them', () => {
    const ORCID2 = '0000-0001-5491-3946'
    const person = (id: string) =>
      sqlite.prepare('SELECT user_id, orcid, orcid_verified FROM people WHERE id = ?').get(id)
    /** A second preprint `pp002` from `s5`, listing bea (by address) as `pb2`. */
    const second = () =>
      sqlite.exec(`
        INSERT INTO preprints (id, seq, title, source, submitter_id) VALUES ('pp002', 2, 'Q', 'native', 'eve');
        INSERT INTO submissions (id, submitter_id, state, preprint_id, version)
          VALUES ('s5', 'eve', 'accepted', 'pp002', 1);
        INSERT INTO people (id, name) VALUES ('pb2', 'B. Bea');
        INSERT INTO submission_authors (id, submission_id, position, name, email, person_id, access)
          VALUES ('e2', 's5', 1, 'B. Bea', 'bea@x.org', 'pb2', 'view');
        INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('pp002', 'pb2', 1);
        INSERT INTO preprint_versions (id, preprint_id, version, title) VALUES ('v2', 'pp002', 1, 'Q');
        INSERT INTO version_authors (version_id, position, person_id, name)
          VALUES ('v2', 1, 'pb2', 'B. Bea');
      `)
    const pointsAt = (id: string) =>
      ['preprint_authors', 'version_authors', 'submission_authors'].map(
        (t) =>
          (
            sqlite.prepare(`SELECT count(*) n FROM ${t} WHERE person_id = ?`).get(id) as {
              n: number
            }
          ).n,
      )

    beforeEach(() => {
      sqlite.exec(`
        INSERT INTO people (id, name) VALUES ('pb', 'Bea'), ('pc', 'Cy'), ('osf:x', 'X');
        UPDATE submission_authors SET person_id = 'pb' WHERE id = 'a2';
        UPDATE submission_authors SET person_id = 'pc' WHERE id = 'a3';
        UPDATE submission_authors SET person_id = 'osf:x' WHERE id = 'a4';
      `)
    })

    it('links the one row to their account, with their verified ORCID iD', async () => {
      // Not before their entries are theirs.
      expect(await adoptPeople(db, user('bea', ORCID2))).toBeNull()
      await claimAuthorRows(db, user('bea', ORCID2), true)
      expect(await adoptPeople(db, user('bea', ORCID2))).toEqual({ person: 'pb', merged: [] })
      expect(person('pb')).toEqual({ user_id: 'bea', orcid: ORCID2, orcid_verified: 1 })
      expect(await adoptPeople(db, user('bea', ORCID2))).toBeNull()
    })

    it('leaves out an iD another row has', async () => {
      sqlite.exec(
        `INSERT INTO people (id, name, orcid, orcid_verified) VALUES ('po', 'Other', '${ORCID}', 1)`,
      )
      await claimAuthorRows(db, user('bea', ORCID), true)
      await adoptPeople(db, user('bea', ORCID))
      expect(person('pb')).toEqual({ user_id: 'bea', orcid: null, orcid_verified: 0 })
    })

    it('merges the rest into the first, or into the row the account has', async () => {
      second()
      await claimAuthorRows(db, user('bea'), true)
      expect(await adoptPeople(db, user('bea'))).toEqual({ person: 'pb', merged: ['pb2'] })
      expect(pointsAt('pb')).toEqual([1, 1, 2])
      expect(person('pb2')).toBeUndefined()

      // A row of their own already (an OSF identity they claimed): that one is kept.
      sqlite.exec(`
        UPDATE people SET user_id = NULL WHERE id = 'pb';
        UPDATE people SET user_id = 'bea', name = 'Bea Osf' WHERE id = 'osf:x';
      `)
      expect(await adoptPeople(db, user('bea'))).toEqual({ person: 'osf:x', merged: ['pb'] })
      expect(pointsAt('osf:x')).toEqual([1, 1, 3])
      expect(person('pb')).toBeUndefined()
    })

    it('merges no row of another surname, and records each merge', async () => {
      // One address (a lab's) on two people's entries: Bea on pp001, Carl Lee on pp002.
      second()
      sqlite.exec(`UPDATE people SET name = 'Carl Lee', family_name = 'Lee' WHERE id = 'pb2'`)
      await claimAuthorRows(db, user('bea', ORCID2), true)
      expect(await adoptPeople(db, user('bea', ORCID2))).toEqual({ person: 'pb', merged: [] })
      expect(person('pb2')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })
      expect(pointsAt('pb2')).toEqual([1, 1, 1])
      expect(
        sqlite.prepare(`SELECT count(*) n FROM events WHERE kind = 'people_merged'`).get(),
      ).toEqual({ n: 0 })

      // Spelled as hers, it merges, and the event says what moved.
      sqlite.exec(`UPDATE people SET name = 'B. Bea', family_name = NULL WHERE id = 'pb2'`)
      expect(await adoptPeople(db, user('bea', ORCID2))).toEqual({ person: 'pb', merged: ['pb2'] })
      const e = sqlite
        .prepare(`SELECT entity_id, data FROM events WHERE kind = 'people_merged'`)
        .get() as { entity_id: string; data: string }
      expect(e.entity_id).toBe('bea')
      expect(JSON.parse(e.data)).toMatchObject({
        into: 'pb',
        people: [{ id: 'pb2', name: 'B. Bea' }],
        preprintAuthors: [{ preprint_id: 'pp002', person_id: 'pb2' }],
        versionAuthors: [{ version_id: 'v2', position: 1, person_id: 'pb2' }],
        submissionAuthors: [{ id: 'e2', person_id: 'pb2' }],
      })
    })

    it('takes the row that is theirs by name, and puts their iD only on a row of their name', async () => {
      second()
      sqlite.exec(`
        UPDATE people SET name = 'Al Kay', family_name = 'Kay' WHERE id = 'pb';
        UPDATE people SET name = 'Bea Vale', family_name = 'Vale' WHERE id = 'pb2';
      `)
      const bea = { ...user('bea', ORCID2), name: 'Bea Vale' }
      await claimAuthorRows(db, bea, true)
      expect(await adoptPeople(db, bea)).toEqual({ person: 'pb2', merged: [] })
      expect(person('pb2')).toEqual({ user_id: 'bea', orcid: ORCID2, orcid_verified: 1 })
      expect(person('pb')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })

      // Only a row of another name waiting: theirs, but without their iD.
      const { d1, sqlite: s2 } = createTestD1()
      s2.exec(`
        INSERT INTO users (id, email, name) VALUES ('bea', 'bea@x.org', 'Bea Vale');
        INSERT INTO submissions (id, submitter_id, state) VALUES ('s1', 'ada', 'accepted');
        INSERT INTO people (id, name, family_name) VALUES ('pk', 'Al Kay', 'Kay');
        INSERT INTO submission_authors (id, submission_id, position, name, email, person_id)
          VALUES ('k1', 's1', 0, 'Al Kay', 'bea@x.org', 'pk');`)
      await claimAuthorRows(d1, bea, true)
      expect(await adoptPeople(d1, bea)).toEqual({ person: 'pk', merged: [] })
      expect(s2.prepare(`SELECT user_id, orcid FROM people WHERE id = 'pk'`).get()).toEqual({
        user_id: 'bea',
        orcid: null,
      })
    })

    it('leaves a row someone else is listed on, OSF people, and an account with several rows', async () => {
      // Another submission lists someone else, by another address, on Cy's row.
      sqlite.exec(`
        INSERT INTO submissions (id, submitter_id, state) VALUES ('s9', 'eve', 'pending');
        INSERT INTO submission_authors (id, submission_id, position, name, email, person_id, access)
          VALUES ('z1', 's9', 0, 'Cy', 'someone@else.org', 'pc', 'view');
      `)
      await claimAuthorRows(db, user('cy'), true)
      expect(await adoptPeople(db, user('cy'))).toBeNull()
      expect(person('pc')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })

      await claimAuthorRows(db, user('dee'), true)
      expect(await adoptPeople(db, user('dee'))).toBeNull()

      sqlite.exec(
        `INSERT INTO people (id, name, user_id) VALUES ('osf:b1', 'B', 'bea'), ('osf:b2', 'B', 'bea')`,
      )
      await claimAuthorRows(db, user('bea'), true)
      expect(await adoptPeople(db, user('bea'))).toBeNull()
      expect(person('pb')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })
    })
    it('waits on a row that one submission lists them twice on', async () => {
      // Bea listed twice on s1 (her row and, by her address, Dee's): neither is adopted.
      sqlite.exec(`UPDATE submission_authors SET user_id = 'bea' WHERE id IN ('a2', 'a4')`)
      expect(await adoptPeople(db, user('bea'))).toBeNull()
    })

    it('links but does not merge a row whose accept can still be undone', async () => {
      second()
      sqlite.exec(`
        INSERT INTO version_dois (version_id, preprint_id, version) VALUES ('v2', 'pp002', 1);
      `)
      await claimAuthorRows(db, user('bea'), true)
      expect(await adoptPeople(db, user('bea'))).toEqual({ person: 'pb', merged: [] })
      expect(person('pb2')).toEqual({ user_id: null, orcid: null, orcid_verified: 0 })
      // Once its DOI is sent, the next sign-in merges it.
      sqlite.exec(`UPDATE version_dois SET deposit_id = 'd1'`)
      expect(await adoptPeople(db, user('bea'))).toEqual({ person: 'pb', merged: ['pb2'] })
    })
  })

  it('claims no entry for an account already on that submission, or an address on it twice', async () => {
    sqlite.exec(`
      INSERT INTO submissions (id, submitter_id, state) VALUES ('s7', 'ada', 'draft');
      INSERT INTO submission_authors (id, submission_id, position, name, email, user_id, access) VALUES
        ('d1', 's7', 0, 'Ada', 'ada@x.org', 'ada', 'view'),
        ('d2', 's7', 1, 'Eve', 'ada@x.org', NULL, 'view'),
        ('d3', 's7', 2, 'Cy', 'cy@x.org', NULL, 'view'),
        ('d4', 's7', 3, 'Cyd', 'cy@x.org', NULL, 'view');
    `)
    await claimAuthorRows(db, user('ada'), true)
    await claimAuthorRows(db, user('cy'), true)
    const owner = (id: string) =>
      (
        sqlite.prepare('SELECT user_id FROM submission_authors WHERE id = ?').get(id) as {
          user_id: string | null
        }
      ).user_id
    expect(['d1', 'd2', 'd3', 'd4'].map(owner)).toEqual(['ada', null, null, null])
  })
})

describe('samePerson', () => {
  const n = (name: string, given: string | null = null, family: string | null = null) => ({
    name,
    given_name: given,
    family_name: family,
  })
  it('matches a surname as a whole name, accents and case aside', () => {
    expect(samePerson(n('Adéla Sodoma'), n('Adela Sodoma'))).toBe(true)
    expect(samePerson(n('H. Falben', 'H.', 'Falben'), n('Hanna Falbén'))).toBe(true)
    expect(samePerson(n('Bea'), n('B. Bea'))).toBe(true)
    expect(samePerson(n('Jean-Luc Picard-Smith', 'Jean-Luc', 'Picard-Smith'), n('J. Smith'))).toBe(
      true,
    )
  })
  it('never inside another name', () => {
    expect(samePerson(n('Al Lee', 'Al', 'Lee'), n('Kathleen Smith'))).toBe(false)
    expect(samePerson(n('Yu Li', 'Yu', 'Li'), n('Alice Wang'))).toBe(false)
    expect(samePerson(n('Kim J'), n('Jane Doe'))).toBe(false)
  })
  it('not when the given names start differently', () => {
    expect(samePerson(n('Wei Wang', 'Wei', 'Wang'), n('Min Wang', 'Min', 'Wang'))).toBe(false)
    expect(samePerson(n('K. Smith'), n('Kathleen Smith'))).toBe(true)
    expect(samePerson(n('Smith', null, 'Smith'), n('Kathleen Smith'))).toBe(true)
  })
  it('not without a name', () => {
    expect(samePerson(n(''), n('Kathleen Smith'))).toBe(false)
    expect(samePerson(n('Lee', null, 'Lee'), { name: null })).toBe(false)
  })
})

describe('a shared address', () => {
  it("adopts a row without the account's iD and merges no other person's", async () => {
    sqlite.exec(`
      INSERT INTO users (id, email, name) VALUES ('kat', 'lab@x.org', 'Kathleen Smith');
      INSERT INTO preprints (id, seq, title, source, submitter_id) VALUES ('pp009', 9, 'R', 'native', 'ada');
      INSERT INTO submissions (id, submitter_id, state, preprint_id, version)
        VALUES ('s9', 'ada', 'accepted', 'pp009', 1);
      INSERT INTO people (id, name, given_name, family_name) VALUES
        ('pl1', 'Al Lee', 'Al', 'Lee'), ('pl2', 'Bo Lee', 'Bo', 'Lee');
      INSERT INTO submission_authors (id, submission_id, position, name, email, person_id) VALUES
        ('l1', 's9', 0, 'Al Lee', 'lab@x.org', 'pl1');
      INSERT INTO submission_authors (id, submission_id, position, name, email, person_id) VALUES
        ('l2', 's1', 5, 'Bo Lee', 'lab@x.org', 'pl2');`)
    const kat = {
      id: 'kat',
      email: 'lab@x.org',
      orcid: ORCID,
      orcidVerified: true,
      name: 'Kathleen Smith',
    }
    await claimAuthorRows(db, kat, true)
    const r = await adoptPeople(db, kat)
    expect(r?.merged).toEqual([])
    expect(
      sqlite.prepare(`SELECT id, orcid FROM people WHERE id IN ('pl1', 'pl2') ORDER BY id`).all(),
    ).toEqual([
      { id: 'pl1', orcid: null },
      { id: 'pl2', orcid: null },
    ])
  })
})
