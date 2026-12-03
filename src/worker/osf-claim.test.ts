// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import {
  claimFromAccount,
  claimOsfRecords,
  IDENTITIES_CLAIM,
  readIdentities,
  recordIdentities,
} from './osf-claim'

let db: D1Database
let sqlite: DatabaseSync
let seq = 0

function person(id: string, opts: { orcid?: string; verified?: boolean; userId?: string } = {}) {
  sqlite
    .prepare('INSERT INTO people (id, name, orcid, orcid_verified, user_id) VALUES (?, ?, ?, ?, ?)')
    .run(id, id, opts.orcid ?? null, opts.verified ? 1 : 0, opts.userId ?? null)
}

function preprint(id: string, osfSubmitter: string, submitterId: string | null = null) {
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, source, osf_submitter_id, submitter_id)
       VALUES (?, ?, ?, 'osf', ?, ?)`,
    )
    .run(id, ++seq, `Preprint ${id}`, osfSubmitter, submitterId)
}

function user(id: string) {
  sqlite.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(id, `${id}@x.org`, id)
}

const submitterOf = (id: string) =>
  (
    sqlite.prepare('SELECT submitter_id FROM preprints WHERE id = ?').get(id) as {
      submitter_id: string | null
    }
  ).submitter_id
const personUser = (id: string) =>
  (sqlite.prepare('SELECT user_id FROM people WHERE id = ?').get(id) as { user_id: string | null })
    .user_id
const events = (kind: string) =>
  sqlite.prepare('SELECT entity_type, entity_id, data FROM events WHERE kind = ?').all(kind) as {
    entity_type: string
    entity_id: string
    data: string
  }[]

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  user('u-ada')
  user('u-bob')
})

describe('readIdentities', () => {
  it('keeps well-formed OSF and ORCID ids from the claim', () => {
    expect(
      readIdentities({ [IDENTITIES_CLAIM]: { osf: 'AbC12', orcid: '0000-0002-1825-0097' } }),
    ).toEqual({ osf: 'abc12', orcid: '0000-0002-1825-0097' })
  })

  it('drops anything else', () => {
    expect(readIdentities({})).toEqual({})
    expect(readIdentities({ [IDENTITIES_CLAIM]: { osf: "x'; --", orcid: 'nope' } })).toEqual({})
  })
})

describe('claimOsfRecords', () => {
  it('claims the OSF person and the preprints they submitted', async () => {
    person('osf:abc12')
    preprint('p1', 'osf:abc12')
    preprint('p2', 'osf:abc12')
    preprint('p3', 'osf:other')

    const r = await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })

    expect(r).toEqual({ people: ['osf:abc12'], preprints: 2, conflicts: [] })
    expect(personUser('osf:abc12')).toBe('u-ada')
    expect(submitterOf('p1')).toBe('u-ada')
    expect(submitterOf('p2')).toBe('u-ada')
    expect(submitterOf('p3')).toBeNull()
    // One event per preprint, and one for the account.
    expect(events('osf.claimed').filter((e) => e.entity_type === 'preprint')).toHaveLength(2)
    const summary = events('osf.claimed').find((e) => e.entity_type === 'user')!
    expect(JSON.parse(summary.data)).toEqual({
      people: [{ id: 'osf:abc12', via: 'osf' }],
      preprints: 2,
    })
  })

  it('is idempotent: a second run changes and logs nothing', async () => {
    person('osf:abc12')
    preprint('p1', 'osf:abc12')
    await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })
    const before = events('osf.claimed').length

    const again = await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })

    expect(again).toEqual({ people: [], preprints: 0, conflicts: [] })
    expect(events('osf.claimed')).toHaveLength(before)
    expect(submitterOf('p1')).toBe('u-ada')
  })

  it('claims by verified ORCID, never by an unverified one', async () => {
    person('osf:ver01', { orcid: '0000-0002-1825-0097', verified: true })
    person('osf:unv01', { orcid: '0000-0002-1825-0097', verified: false })
    preprint('p1', 'osf:ver01')
    preprint('p2', 'osf:unv01')

    const r = await claimOsfRecords(db, 'u-ada', { orcid: '0000-0002-1825-0097' })

    expect(r.people).toEqual(['osf:ver01'])
    expect(submitterOf('p1')).toBe('u-ada')
    expect(submitterOf('p2')).toBeNull()
    expect(personUser('osf:unv01')).toBeNull()
  })

  it('refuses a person already linked to another account, and flags it once', async () => {
    person('osf:abc12', { userId: 'u-bob' })
    preprint('p1', 'osf:abc12', 'u-bob')
    preprint('p2', 'osf:abc12')

    const r = await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })
    await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })

    expect(r).toEqual({
      people: [],
      preprints: 0,
      conflicts: [{ personId: 'osf:abc12', userId: 'u-bob' }],
    })
    expect(personUser('osf:abc12')).toBe('u-bob')
    expect(submitterOf('p1')).toBe('u-bob')
    expect(submitterOf('p2')).toBeNull()
    const flags = events('osf.claim_conflict')
    expect(flags).toHaveLength(1)
    expect(flags[0]!.entity_id).toBe('u-ada')
    expect(JSON.parse(flags[0]!.data)).toEqual({ personId: 'osf:abc12', linkedTo: 'u-bob' })
  })

  it('never takes a preprint that already has a submitter', async () => {
    person('osf:abc12')
    preprint('p1', 'osf:abc12', 'u-bob')
    const r = await claimOsfRecords(db, 'u-ada', { osf: 'abc12' })
    expect(r.preprints).toBe(0)
    expect(submitterOf('p1')).toBe('u-bob')
  })

  it('lets an admin claim a person by hand, logged as the admin', async () => {
    person('osf:merged')
    preprint('p1', 'osf:merged')
    const r = await claimOsfRecords(
      db,
      'u-ada',
      {},
      { personIds: ['osf:merged'], actorId: 'admin' },
    )
    expect(r.people).toEqual(['osf:merged'])
    expect(submitterOf('p1')).toBe('u-ada')
    const row = sqlite
      .prepare("SELECT actor_id FROM events WHERE kind = 'osf.claimed' AND entity_type = 'user'")
      .get() as { actor_id: string }
    expect(row.actor_id).toBe('admin')
  })

  it('does nothing for an account with no identities', async () => {
    person('osf:abc12')
    preprint('p1', 'osf:abc12')
    expect(await claimOsfRecords(db, 'u-ada', {})).toEqual({
      people: [],
      preprints: 0,
      conflicts: [],
    })
  })
})

describe('recordIdentities', () => {
  const row = (id: string) =>
    sqlite.prepare('SELECT osf_guid, orcid, orcid_verified FROM users WHERE id = ?').get(id) as {
      osf_guid: string | null
      orcid: string | null
      orcid_verified: number
    }

  it('stores the GUID and the ORCID as verified', async () => {
    const usable = await recordIdentities(
      db,
      { id: 'u-ada', osfGuid: null, orcid: '0000-0001-0000-0000', orcidVerified: false },
      { osf: 'abc12', orcid: '0000-0002-1825-0097' },
    )
    expect(usable).toEqual({ osf: 'abc12', orcid: '0000-0002-1825-0097' })
    expect(row('u-ada')).toEqual({
      osf_guid: 'abc12',
      orcid: '0000-0002-1825-0097',
      orcid_verified: 1,
    })
  })

  it('refuses a GUID another account holds, and flags it', async () => {
    sqlite.prepare("UPDATE users SET osf_guid = 'abc12' WHERE id = 'u-bob'").run()
    const usable = await recordIdentities(
      db,
      { id: 'u-ada', osfGuid: null, orcid: null, orcidVerified: false },
      { osf: 'abc12' },
    )
    expect(usable).toEqual({})
    expect(row('u-ada').osf_guid).toBeNull()
    expect(events('osf.guid_conflict')).toHaveLength(1)
  })
})

describe('claimFromAccount', () => {
  const link = (id: string, guid: string | null, orcid: string | null = null, verified = false) =>
    sqlite
      .prepare('UPDATE users SET osf_guid = ?, orcid = ?, orcid_verified = ? WHERE id = ?')
      .run(guid, orcid, verified ? 1 : 0, id)

  it('claims an OSF person imported after the account signed in', async () => {
    link('u-ada', 'abc12')
    // Signed in before any record of theirs was imported: nothing to claim.
    expect(await claimFromAccount(db, 'u-ada')).toBeNull()
    person('osf:abc12')
    const r = await claimFromAccount(db, 'u-ada')
    expect(r?.people).toEqual(['osf:abc12'])
    expect(personUser('osf:abc12')).toBe('u-ada')
    // Already theirs: nothing more to do, and nothing written.
    expect(await claimFromAccount(db, 'u-ada')).toBeNull()
    expect(events('osf.claimed')).toHaveLength(1)
  })

  it('claims by the stored ORCID only when it was verified', async () => {
    person('osf:orc01', { orcid: '0000-0002-1825-0097', verified: true })
    link('u-bob', null, '0000-0002-1825-0097', false)
    expect(await claimFromAccount(db, 'u-bob')).toBeNull()
    link('u-bob', null, '0000-0002-1825-0097', true)
    expect((await claimFromAccount(db, 'u-bob'))?.people).toEqual(['osf:orc01'])
  })

  it('leaves a person another account holds', async () => {
    person('osf:abc12', { userId: 'u-bob' })
    link('u-ada', 'abc12')
    expect(await claimFromAccount(db, 'u-ada')).toBeNull()
    expect(personUser('osf:abc12')).toBe('u-bob')
  })
})
