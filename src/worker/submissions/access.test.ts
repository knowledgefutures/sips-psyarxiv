// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { authorView, managesPreprint, MY_PREPRINTS_WHERE, MY_ROLE, preprintRole } from './access'
import { preprintPeople, setPreprintAccess } from './coauthors'

let db: D1Database
let sqlite: DatabaseSync

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  for (const u of ['grace', 'ada', 'reader', 'stranger'])
    sqlite.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(u, `${u}@x.org`, u)
  const people: [string, string | null][] = [
    ['osf:ph9rr', 'grace'],
    ['osf:hkw4x', 'ada'],
    ['osf:rd001', 'reader'],
    ['osf:nobody', null],
  ]
  for (const [id, user] of people)
    sqlite.prepare('INSERT INTO people (id, name, user_id) VALUES (?, ?, ?)').run(id, id, user)
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, source, submitter_id) VALUES ('qup53', 1, 'Q', 'osf', 'ada')`,
    )
    .run()
  const permissions: [string, string][] = [
    ['osf:hkw4x', 'admin'],
    ['osf:ph9rr', 'write'],
    ['osf:rd001', 'read'],
  ]
  for (const [person, permission] of permissions)
    sqlite
      .prepare(`INSERT INTO preprint_permissions VALUES ('qup53', ?, ?)`)
      .run(person, permission)
})

describe('rights on a posted preprint', () => {
  it('gives the submitter and OSF editors the rights, and readers none', async () => {
    expect(await preprintRole(db, 'ada', 'qup53')).toBe('submitter')
    expect(await preprintRole(db, 'grace', 'qup53')).toBe('write')
    expect(await preprintRole(db, 'reader', 'qup53')).toBe('read')
    expect(await preprintRole(db, 'stranger', 'qup53')).toBeNull()
    expect(await managesPreprint(db, 'grace', 'qup53')).toBe(true)
    expect(await managesPreprint(db, 'reader', 'qup53')).toBe(false)
    expect(await managesPreprint(db, 'stranger', 'qup53')).toBe(false)
  })

  it('lists it under My preprints for each of them, with their role', async () => {
    const mine = async (u: string) =>
      (
        await db
          .prepare(`SELECT p.id, ${MY_ROLE} AS role FROM preprints p WHERE ${MY_PREPRINTS_WHERE}`)
          .bind(u)
          .all<{ id: string; role: string }>()
      ).results
    expect(await mine('grace')).toEqual([{ id: 'qup53', role: 'write' }])
    expect(await mine('reader')).toEqual([{ id: 'qup53', role: 'read' }])
    expect(await mine('ada')).toEqual([{ id: 'qup53', role: 'submitter' }])
    expect(await mine('stranger')).toEqual([])
  })
})

describe("an OSF-era preprint's contributors", () => {
  it('lists them with their access, admins fixed', async () => {
    const { source, people } = await preprintPeople(db, 'qup53', 'ada')
    expect(source).toBe('osf')
    const by = Object.fromEntries(people.map((p) => [p.id, p]))
    expect(by['osf:hkw4x']).toMatchObject({ admin: true, access: 'edit', signedIn: true })
    expect(by['osf:ph9rr']).toMatchObject({ admin: false, access: 'edit' })
    expect(by['osf:rd001']).toMatchObject({ admin: false, access: 'view' })
  })

  it('changes write and read here, leaving admins alone', async () => {
    await setPreprintAccess(
      db,
      'qup53',
      [
        { id: 'osf:ph9rr', access: 'view' },
        { id: 'osf:rd001', access: 'edit' },
        { id: 'osf:hkw4x', access: 'view' },
      ],
      { id: 'ada', role: 'author' },
    )
    expect(await preprintRole(db, 'grace', 'qup53')).toBe('read')
    expect(await preprintRole(db, 'reader', 'qup53')).toBe('write')
    const admin = (await preprintPeople(db, 'qup53', 'ada')).people.find(
      (p) => p.id === 'osf:hkw4x',
    )
    expect(admin?.admin).toBe(true)
  })

  it('refuses someone who is not a contributor', async () => {
    await expect(
      setPreprintAccess(db, 'qup53', [{ id: 'osf:nobody', access: 'edit' }], {
        id: 'ada',
        role: 'author',
      }),
    ).rejects.toThrow()
  })
})

describe('the author bar on a preprint page', () => {
  it("gives each author their role, a claimed OSF contributor's included", async () => {
    expect(await authorView(db, 'ada', 'qup53')).toEqual({
      role: 'submitter',
      state: 'published',
      openSubmissionId: null,
      openSubmissionMine: false,
      withdrawal: null,
    })
    expect((await authorView(db, 'grace', 'qup53')).role).toBe('write')
    expect((await authorView(db, 'reader', 'qup53')).role).toBe('read')
  })

  it('says nothing to someone who is not an author, or of a preprint that does not exist', async () => {
    expect(await authorView(db, 'stranger', 'qup53')).toEqual({ role: null })
    expect(await authorView(db, 'ada', 'nope1')).toEqual({ role: null })
  })

  it('shows a withdrawal request, and whose it is', async () => {
    sqlite
      .prepare(
        `INSERT INTO withdrawal_requests (id, preprint_id, requester_id, reason) VALUES ('w1', 'qup53', 'grace', 'error')`,
      )
      .run()
    expect((await authorView(db, 'grace', 'qup53')).withdrawal).toMatchObject({
      id: 'w1',
      state: 'pending',
      mine: true,
    })
    expect((await authorView(db, 'ada', 'qup53')).withdrawal).toMatchObject({ mine: false })
  })
})
