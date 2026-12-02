// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { managesPreprint, MY_PREPRINTS_WHERE, MY_ROLE, preprintRole } from './access'
import { osfPreprintPeople, setOsfAccess } from './coauthors'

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
    const people = await osfPreprintPeople(db, 'qup53')
    const by = Object.fromEntries(people.map((p) => [p.id, p]))
    expect(by['osf:hkw4x']).toMatchObject({ admin: true, access: 'edit', signedIn: true })
    expect(by['osf:ph9rr']).toMatchObject({ admin: false, access: 'edit' })
    expect(by['osf:rd001']).toMatchObject({ admin: false, access: 'view' })
  })

  it('changes write and read here, leaving admins alone', async () => {
    await setOsfAccess(db, 'qup53', [
      { id: 'osf:ph9rr', access: 'view' },
      { id: 'osf:rd001', access: 'edit' },
      { id: 'osf:hkw4x', access: 'view' },
    ])
    expect(await preprintRole(db, 'grace', 'qup53')).toBe('read')
    expect(await preprintRole(db, 'reader', 'qup53')).toBe('write')
    const admin = (await osfPreprintPeople(db, 'qup53')).find((p) => p.id === 'osf:hkw4x')
    expect(admin?.admin).toBe(true)
  })

  it('refuses someone who is not a contributor', async () => {
    await expect(
      setOsfAccess(db, 'qup53', [{ id: 'osf:nobody', access: 'edit' }]),
    ).rejects.toThrow()
  })
})
