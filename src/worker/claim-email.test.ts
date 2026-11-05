// @vitest-environment node
/**
 * A KF account arriving with a new email another row already holds. The same bug locked an
 * editor out of the Bulletin on 2026-11-04: her new address had been added by hand before she
 * changed her KF email, and copying it onto her row hit the unique index on every request.
 * Here the hand-added rows come from admins adding moderators and beta testers by email.
 */
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import { claimEmail } from './middleware'

let db: D1Database
let sqlite: DatabaseSync

const ada = { id: 'sub-ada', email: 'ada@old.org', role: 'author' as const, betaTester: false }
const rows = () =>
  sqlite.prepare('SELECT id, email FROM users ORDER BY id').all() as { id: string; email: string }[]

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, role, last_seen_at)
       VALUES ('sub-ada', 'ada@old.org', 'Ada', 'author', '2026-11-04 10:00:00')`,
    )
    .run()
})

describe('claimEmail', () => {
  it('takes a new email nobody else has', async () => {
    expect(await claimEmail(db, ada, 'ada@new.org')).toEqual({
      email: 'ada@new.org',
      role: 'author',
      betaTester: false,
    })
  })

  it("folds in an admin's placeholder for the new address, keeping the higher role", async () => {
    sqlite
      .prepare(
        `INSERT INTO users (id, email, name, role, beta_tester)
         VALUES ('placeholder', 'Ada@New.org', 'ada', 'moderator', 1)`,
      )
      .run()
    expect(await claimEmail(db, ada, 'ada@new.org')).toEqual({
      email: 'ada@new.org',
      role: 'moderator',
      betaTester: true,
    })
    expect(rows()).toEqual([{ id: 'sub-ada', email: 'ada@old.org' }])
  })

  it("moves anything linked to the placeholder onto the person's row", async () => {
    sqlite
      .prepare(
        `INSERT INTO users (id, email, name, role) VALUES ('placeholder', 'ada@new.org', 'ada', 'moderator')`,
      )
      .run()
    sqlite
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind)
         VALUES ('e1', 'user', 'placeholder', 'admin', 'user_added')`,
      )
      .run()
    await claimEmail(db, ada, 'ada@new.org')
    expect(sqlite.prepare('SELECT entity_id FROM events WHERE id = ?').get('e1')).toEqual({
      entity_id: 'sub-ada',
    })
  })

  it('keeps the old email when the new one belongs to an account that has signed in', async () => {
    sqlite
      .prepare(
        `INSERT INTO users (id, email, name, role, last_seen_at)
         VALUES ('sub-other', 'ada@new.org', 'Other', 'author', '2026-11-01 10:00:00')`,
      )
      .run()
    expect(await claimEmail(db, ada, 'ada@new.org')).toEqual({
      email: 'ada@old.org',
      role: 'author',
      betaTester: false,
    })
    expect(rows()).toHaveLength(2)
  })

  it('leaves the row able to take the email afterwards (the update that used to fail)', async () => {
    sqlite
      .prepare(
        `INSERT INTO users (id, email, name, role) VALUES ('placeholder', 'ada@new.org', 'ada', 'author')`,
      )
      .run()
    const out = await claimEmail(db, ada, 'ada@new.org')
    sqlite.prepare('UPDATE users SET email = ? WHERE id = ?').run(out.email, 'sub-ada')
    expect(rows()).toEqual([{ id: 'sub-ada', email: 'ada@new.org' }])
  })
})
