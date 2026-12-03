import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import type { AppContext, SessionUser } from './env'
import { findOrCreateUser } from './middleware'

function setup() {
  const { d1, sqlite } = createTestD1()
  // An admin added by email, who has signed in before under KF identity `kf-ada`, and a
  // moderator added by email who hasn't signed in yet.
  sqlite.exec(`
    INSERT INTO users (id, email, name, role, last_seen_at, kf_sub)
    VALUES ('row-ada', 'ada@example.org', 'Ada', 'admin', '2026-11-01 10:00:00', 'kf-ada');
    INSERT INTO users (id, email, name, role)
    VALUES ('row-new', 'new@example.org', 'New moderator', 'moderator');
  `)
  const c = { env: { DB: d1, BOOTSTRAP_ADMIN_EMAILS: '' } } as unknown as AppContext
  const session = (s: Partial<SessionUser>): SessionUser => ({
    sub: 'kf-x',
    email: 'x@example.org',
    name: 'X',
    ...s,
  })
  return { c, sqlite, session }
}

describe('findOrCreateUser', () => {
  it('finds a row taken over earlier by its KF identity', async () => {
    const { c, session } = setup()
    const { row } = await findOrCreateUser(c, session({ sub: 'kf-ada', email: 'ada@example.org' }))
    expect(row.id).toBe('row-ada')
  })

  it('refuses another identity carrying the address unverified, even on a row in use', async () => {
    const { c, session } = setup()
    await expect(
      findOrCreateUser(c, session({ sub: 'kf-mallory', email: 'ada@example.org' })),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      findOrCreateUser(
        c,
        session({ sub: 'kf-mallory', email: 'ADA@example.org', emailVerified: false }),
      ),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('hands a row to a verified address and remembers the identity', async () => {
    const { c, sqlite, session } = setup()
    const s = session({ sub: 'kf-new', email: 'new@example.org', emailVerified: true })
    expect((await findOrCreateUser(c, s)).row).toMatchObject({ id: 'row-new', role: 'moderator' })
    expect(sqlite.prepare("SELECT kf_sub FROM users WHERE id = 'row-new'").get()).toEqual({
      kf_sub: 'kf-new',
    })
    // Later requests find it by identity, whatever the cookie says about the email.
    const { emailVerified: _, ...withoutClaim } = s
    const again = await findOrCreateUser(c, withoutClaim)
    expect(again.row.id).toBe('row-new')
  })

  it('creates an author row for someone new', async () => {
    const { c, session } = setup()
    const { row, created } = await findOrCreateUser(c, session({ emailVerified: true }))
    expect(created).toBe(true)
    expect(row).toMatchObject({ id: 'kf-x', role: 'author' })
  })

  it('makes no row for an address KF Auth has not verified', async () => {
    // Otherwise someone carrying another person's address would hold the row that its owner, or
    // an admin adding the address as a moderator, lands on later.
    const { c, sqlite, session } = setup()
    const mallory = { sub: 'kf-mallory', email: 'victim@example.org' }
    for (const claim of [{ emailVerified: false }, {}]) {
      await expect(findOrCreateUser(c, session({ ...mallory, ...claim }))).rejects.toMatchObject({
        status: 403,
      })
    }
    expect(sqlite.prepare("SELECT count(*) AS n FROM users WHERE id = 'kf-mallory'").get()).toEqual(
      {
        n: 0,
      },
    )
  })

  it('still finds the row of someone who has one, whatever the cookie says of the email', async () => {
    const { c, session } = setup()
    const s = session({ sub: 'kf-ada', email: 'ada@example.org', emailVerified: false })
    expect((await findOrCreateUser(c, s)).row.id).toBe('row-ada')
  })
})
