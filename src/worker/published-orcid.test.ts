// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import { loadVersionRecord } from './dois/input'
import { spreadOrcid } from './published-orcid'

const ORCID = '0000-0002-7971-1678'
const OTHER = '0000-0001-2345-6789'

let db: D1Database
let sqlite: DatabaseSync
let env: { DB: D1Database; APP_URL: string }

function user(id: string, orcid: string | null, verified = true) {
  sqlite
    .prepare('INSERT INTO users (id, email, name, orcid, orcid_verified) VALUES (?, ?, ?, ?, ?)')
    .run(id, `${id}@x.org`, id, orcid, verified ? 1 : 0)
}

function person(id: string, userId: string | null, orcid: string | null = null) {
  sqlite
    .prepare('INSERT INTO people (id, name, user_id, orcid) VALUES (?, ?, ?, ?)')
    // Named as the account is (users are named by their id here), so the page is surely theirs.
    .run(id, userId ?? id, userId, orcid)
}

function preprint(id: string, versions: number) {
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, state, current_version, source, license_id)
       VALUES (?, ?, ?, 'published', ?, 'native', 'cc-by')`,
    )
    .run(id, Math.floor(Math.random() * 1e9), `Preprint ${id}`, versions)
  for (let n = 1; n <= versions; n++) {
    sqlite
      .prepare(
        `INSERT INTO preprint_versions (id, preprint_id, version, title, posted_at, state,
           license_id, language)
         VALUES (?, ?, ?, ?, '2026-12-05 10:00:00', 'published', 'cc-by', 'en')`,
      )
      .run(`${id}-v${n}`, id, n, `Title ${id}`)
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version, doi, status, mode, stale)
         VALUES (?, ?, ?, ?, 'registered', 'live', 0)`,
      )
      .run(`${id}-v${n}`, id, n, `10.31234/${id}_v${n}`)
  }
}

function author(
  versionId: string,
  position: number,
  personId: string,
  orcid: string | null = null,
) {
  sqlite
    .prepare(
      `INSERT INTO version_authors (version_id, position, person_id, name, orcid)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(versionId, position, personId, personId, orcid)
}

const orcidOf = (versionId: string, position: number) =>
  (
    sqlite
      .prepare('SELECT orcid FROM version_authors WHERE version_id = ? AND position = ?')
      .get(versionId, position) as { orcid: string | null }
  ).orcid
const stale = (preprintId: string) =>
  sqlite
    .prepare('SELECT version_id, stale FROM version_dois WHERE preprint_id = ? ORDER BY version_id')
    .all(preprintId)
const events = (kind: string) =>
  sqlite.prepare('SELECT entity_type, entity_id, data FROM events WHERE kind = ?').all(kind) as {
    entity_type: string
    entity_id: string
    data: string
  }[]

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  env = { DB: db, APP_URL: 'https://www.psyarxiv.org' }
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO licenses (id, name, url) VALUES ('cc-by', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')`,
    )
    .run()
})

describe('spreadOrcid', () => {
  it('fills the account’s entries on every version and sends the DOIs again', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie')
    person('p-bob', null)
    preprint('aaaaa', 2)
    for (const v of ['aaaaa-v1', 'aaaaa-v2']) {
      author(v, 0, 'p-bob')
      author(v, 1, 'p-katie')
    }

    const r = await spreadOrcid(env, 'u-katie')

    expect(r).toEqual({
      orcid: ORCID,
      entries: expect.arrayContaining(['aaaaa-v1:1', 'aaaaa-v2:1']),
      preprints: ['aaaaa'],
      people: ['p-katie'],
    })
    expect(orcidOf('aaaaa-v1', 1)).toBe(ORCID)
    expect(orcidOf('aaaaa-v2', 1)).toBe(ORCID)
    expect(orcidOf('aaaaa-v1', 0)).toBeNull()
    expect(stale('aaaaa')).toEqual([
      { version_id: 'aaaaa-v1', stale: 1 },
      { version_id: 'aaaaa-v2', stale: 1 },
    ])
    // The author page too, as verified.
    expect(
      sqlite.prepare("SELECT orcid, orcid_verified FROM people WHERE id = 'p-katie'").get(),
    ).toEqual({ orcid: ORCID, orcid_verified: 1 })
    expect(events('author_orcid_added')).toEqual([
      {
        entity_type: 'preprint',
        entity_id: 'aaaaa',
        data: JSON.stringify({ userId: 'u-katie', orcid: ORCID, versions: [1, 2] }),
      },
    ])
    expect(events('orcid.spread')).toHaveLength(1)
  })

  it('goes to Crossref as authenticated', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie')
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-katie')

    await spreadOrcid(env, 'u-katie')

    const record = await loadVersionRecord(db, 'aaaaa-v1', 'live')
    expect(record?.authors[0]).toMatchObject({ orcid: ORCID, orcidVerified: true })
  })

  it('writes nothing the second time', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie')
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-katie')

    await spreadOrcid(env, 'u-katie')
    sqlite.prepare('UPDATE version_dois SET stale = 0').run()

    expect(await spreadOrcid(env, 'u-katie')).toBeNull()
    expect(stale('aaaaa')).toEqual([{ version_id: 'aaaaa-v1', stale: 0 }])
    expect(events('orcid.spread')).toHaveLength(1)
  })

  it('never replaces an iD an entry or author page has', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie', OTHER)
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-katie', OTHER)

    expect(await spreadOrcid(env, 'u-katie')).toBeNull()
    expect(orcidOf('aaaaa-v1', 0)).toBe(OTHER)
    expect(stale('aaaaa')).toEqual([{ version_id: 'aaaaa-v1', stale: 0 }])
  })

  it('does nothing without a verified iD', async () => {
    user('u-typed', ORCID, false)
    person('p-typed', 'u-typed')
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-typed')

    expect(await spreadOrcid(env, 'u-typed')).toBeNull()
    expect(orcidOf('aaaaa-v1', 0)).toBeNull()
  })

  it('leaves entries that are not the account’s', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie')
    person('p-namesake', null)
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-namesake')

    const r = await spreadOrcid(env, 'u-katie')

    expect(r?.entries).toEqual([])
    expect(orcidOf('aaaaa-v1', 0)).toBeNull()
    expect(stale('aaaaa')).toEqual([{ version_id: 'aaaaa-v1', stale: 0 }])
  })

  it('skips a version where someone else has the iD or the account is listed twice', async () => {
    user('u-katie', ORCID)
    person('p-katie', 'u-katie')
    person('p-bob', null)
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-bob', ORCID)
    author('aaaaa-v1', 1, 'p-katie')
    preprint('bbbbb', 1)
    author('bbbbb-v1', 0, 'p-katie')
    author('bbbbb-v1', 1, 'p-katie')

    const r = await spreadOrcid(env, 'u-katie')

    expect(r?.entries).toEqual([])
    expect(orcidOf('aaaaa-v1', 1)).toBeNull()
    expect(orcidOf('bbbbb-v1', 0)).toBeNull()
  })

  it('skips a version where the account is listed under two author pages', async () => {
    user('u-katie', ORCID)
    person('osf:katie', 'u-katie')
    person('p-katie', 'u-katie')
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'osf:katie')
    author('aaaaa-v1', 1, 'p-katie')

    const r = await spreadOrcid(env, 'u-katie')

    expect(r?.entries).toEqual([])
    expect(orcidOf('aaaaa-v1', 0)).toBeNull()
    expect(orcidOf('aaaaa-v1', 1)).toBeNull()
  })

  it('sends again a preprint whose versions read the author page', async () => {
    user('u-katie', ORCID)
    person('osf:katie', 'u-katie')
    preprint('aaaaa', 1)
    sqlite
      .prepare(
        `INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('aaaaa', 'osf:katie', 0)`,
      )
      .run()

    const r = await spreadOrcid(env, 'u-katie')

    expect(r).toMatchObject({ entries: [], preprints: ['aaaaa'], people: ['osf:katie'] })
    expect(stale('aaaaa')).toEqual([{ version_id: 'aaaaa-v1', stale: 1 }])
  })

  it('gives no iD to an author page adopted by email under another name', async () => {
    user('u-bea', ORCID)
    sqlite.prepare(`UPDATE users SET name = 'Bea Smith' WHERE id = 'u-bea'`).run()
    sqlite
      .prepare('INSERT INTO people (id, name, user_id) VALUES (?, ?, ?)')
      .run('p-al', 'Al Kay', 'u-bea')
    preprint('aaaaa', 1)
    author('aaaaa-v1', 0, 'p-al')

    expect(await spreadOrcid(env, 'u-bea')).toBeNull()
    expect(orcidOf('aaaaa-v1', 0)).toBeNull()
  })

  it('leaves the author page when another account’s page holds the iD', async () => {
    user('u-katie', ORCID)
    user('u-other', null)
    person('p-katie', 'u-katie')
    person('p-other', 'u-other', ORCID)

    expect(await spreadOrcid(env, 'u-katie')).toBeNull()
    expect(sqlite.prepare("SELECT orcid FROM people WHERE id = 'p-katie'").get()).toEqual({
      orcid: null,
    })
  })
})
