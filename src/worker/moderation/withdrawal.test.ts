// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { getPreprint, publicRecord, search } from '../catalog/search'
import type { WorkerEnv } from '../env'
import { removeFiles, restorable, restorePreprint, withdrawPreprint } from './withdrawal'

let db: D1Database
let sqlite: DatabaseSync
const env = () => ({ DB: db }) as unknown as WorkerEnv

/**
 * `abcde`, posted here in two versions with files. `osf01`, from OSF: v1 withdrawn on OSF alone
 * in 2025, v2 still up.
 */
beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at,
        version_posted_at, source)
      VALUES ('abcde', 1, 'Memory and sleep', 'An abstract.', 'published', 2, '2026-01-01 10:00:00',
        '2026-06-01 10:00:00', 'native'),
             ('osf01', 2, 'From OSF', 'OSF abstract.', 'published', 2, '2024-01-01 10:00:00',
        '2025-01-01 10:00:00', 'osf');
    INSERT INTO preprint_versions (id, preprint_id, version, title, posted_at, state, withdrawn_at, file_hash, file_name)
      VALUES ('v-1', 'abcde', 1, 'Memory and sleep', '2026-01-01 10:00:00', 'published', NULL, 'h1', 'one.pdf'),
             ('v-2', 'abcde', 2, 'Memory and sleep', '2026-06-01 10:00:00', 'published', NULL, 'h2', 'two.pdf'),
             ('osf01_v1', 'osf01', 1, 'From OSF', '2024-01-01 10:00:00', 'withdrawn', '2025-03-01 10:00:00', 'h3', 'a.pdf'),
             ('osf01_v2', 'osf01', 2, 'From OSF', '2025-01-01 10:00:00', 'published', NULL, 'h4', 'b.pdf');
  `)
})

const logWithdrawal = (id: string, source: 'osf' | null = null) =>
  sqlite
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, kind, from_state, to_state, data)
       VALUES (?, 'preprint', ?, 'withdrawn', 'published', 'withdrawn', ?)`,
    )
    .run(`ev-${id}`, id, source ? JSON.stringify({ source }) : null)

const row = (id: string) =>
  sqlite
    .prepare(
      `SELECT state, withdrawal_reason, removed_at IS NOT NULL AS filesRemoved, removal_category
       FROM preprints WHERE id = ?`,
    )
    .get(id)
const versionStates = (id: string) =>
  sqlite
    .prepare('SELECT version, state FROM preprint_versions WHERE preprint_id = ? ORDER BY version')
    .all(id)

describe('withdrawing', () => {
  it('keeps the files unless asked to remove them', async () => {
    await withdrawPreprint(db, 'abcde', 'An error in the analysis.')
    expect(row('abcde')).toEqual({
      state: 'withdrawn',
      withdrawal_reason: 'An error in the analysis.',
      filesRemoved: 0,
      removal_category: null,
    })
    const rec = publicRecord((await getPreprint(env(), 'abcde'))!)
    expect(rec.filesAvailable).toBe(true)
    expect(rec.fileUrl).not.toBeNull()
  })

  it('with the files removed: one status, the metadata public, no file links (#82, M11)', async () => {
    await withdrawPreprint(db, 'abcde', 'Withdrawn at the request of a third party.', 'person')
    expect(row('abcde')).toEqual({
      state: 'withdrawn',
      withdrawal_reason: 'Withdrawn at the request of a third party.',
      filesRemoved: 1,
      removal_category: 'person',
    })
    expect(versionStates('abcde')).toEqual([
      { version: 1, state: 'withdrawn' },
      { version: 2, state: 'withdrawn' },
    ])
    const staff = (await getPreprint(env(), 'abcde'))!
    expect(staff.fileUrl).not.toBeNull()
    const rec = publicRecord(staff)
    expect(rec).toMatchObject({
      state: 'withdrawn',
      filesAvailable: false,
      title: 'Withdrawn: Memory and sleep',
      abstract: 'An abstract.',
      fileUrl: null,
      viewUrl: null,
    })
    expect(rec.versions.every((v) => v.fileUrl === null && v.viewUrl === null)).toBe(true)
  })

  it('is out of the default search and found with the status filter', async () => {
    await withdrawPreprint(db, 'abcde', 'Gone.', 'legal')
    const ids = async (state?: 'withdrawn' | 'all') =>
      (await search(env(), state ? { state } : {})).results.map((r) => r.id)
    expect(await ids()).toEqual(['osf01'])
    expect(await ids('withdrawn')).toEqual(['abcde'])
    expect((await ids('all')).sort()).toEqual(['abcde', 'osf01'])
  })

  it('happens once', async () => {
    await withdrawPreprint(db, 'abcde', 'Once.')
    await expect(withdrawPreprint(db, 'abcde', 'Twice.')).rejects.toMatchObject({ status: 409 })
  })
})

describe('removing the files later', () => {
  it('only of a withdrawn preprint that still has them', async () => {
    await expect(removeFiles(db, 'abcde', 'legal')).rejects.toMatchObject({ status: 409 })
    await withdrawPreprint(db, 'abcde', 'An error.')
    await removeFiles(db, 'abcde', 'legal')
    expect(row('abcde')).toMatchObject({ filesRemoved: 1, removal_category: 'legal' })
    await expect(removeFiles(db, 'abcde', 'other')).rejects.toMatchObject({ status: 409 })
  })
})

describe('restoring', () => {
  it('only a withdrawal made here, and not purged', async () => {
    await withdrawPreprint(db, 'osf01', 'Withdrawn on OSF.')
    logWithdrawal('osf01', 'osf')
    expect(await restorable(db, 'osf01')).toBe(false)
    await expect(restorePreprint(db, 'osf01')).rejects.toMatchObject({ status: 409 })

    await withdrawPreprint(db, 'abcde', 'An error.', 'other')
    expect(await restorable(db, 'abcde')).toBe(false)
    logWithdrawal('abcde')
    expect(await restorable(db, 'abcde')).toBe(true)
    sqlite.exec(`UPDATE preprints SET purged_at = '2026-11-02' WHERE id = 'abcde'`)
    expect(await restorable(db, 'abcde')).toBe(false)
  })

  it('posts it again with its files, and clears the withdrawal', async () => {
    await withdrawPreprint(db, 'abcde', 'An error.', 'public')
    logWithdrawal('abcde')
    expect(await restorePreprint(db, 'abcde')).toBe(true)
    expect(row('abcde')).toEqual({
      state: 'published',
      withdrawal_reason: null,
      filesRemoved: 0,
      removal_category: null,
    })
    expect(versionStates('abcde')).toEqual([
      { version: 1, state: 'published' },
      { version: 2, state: 'published' },
    ])
    const rec = publicRecord((await getPreprint(env(), 'abcde'))!)
    expect(rec).toMatchObject({ state: 'published', filesAvailable: true })
    expect(rec.fileUrl).not.toBeNull()
    expect(await restorable(db, 'abcde')).toBe(false)
  })

  it('leaves a version withdrawn before the withdrawal withdrawn', async () => {
    await withdrawPreprint(db, 'osf01', 'Withdrawn here.')
    logWithdrawal('osf01')
    expect(await restorePreprint(db, 'osf01')).toBe(false)
    expect(versionStates('osf01')).toEqual([
      { version: 1, state: 'withdrawn' },
      { version: 2, state: 'published' },
    ])
  })
})

describe('migration 0047: removed becomes withdrawn with the files removed', () => {
  const MIGRATION = readFileSync(
    join(import.meta.dirname, '../../db/migrations/0047_withdrawn_files_removed.sql'),
    'utf8',
  )
    .split('--> statement-breakpoint')
    .filter((x) => x.trim() && !/^\s*(--.*\n\s*)*ALTER TABLE/.test(x))

  it('converts removed preprints and OSF-era withdrawals, and leaves the rest', () => {
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source, removed_at, removal_reason, purged_at)
        VALUES ('rm001', 3, 'Removed preprint', 'removed', 1, 'native', '2026-11-01 10:00:00', 'Court order', '2026-11-02 10:00:00'),
               ('rm002', 4, 'Taken down', 'removed', 1, 'native', '2026-11-03 10:00:00', 'Copyright', NULL);
      INSERT INTO preprint_versions (id, preprint_id, version, title, state)
        VALUES ('rm001_v1', 'rm001', 1, 'Removed preprint', 'removed'),
               ('rm002_v1', 'rm002', 1, 'Taken down', 'removed');
      INSERT INTO preprints (id, seq, title, state, current_version, source, withdrawn_at, withdrawal_reason)
        VALUES ('osfwd', 5, 'Withdrawn on OSF', 'withdrawn', 1, 'osf', '2025-01-01 10:00:00', 'Error'),
               ('osfhr', 6, 'Withdrawn here', 'withdrawn', 1, 'osf', '2026-11-10 10:00:00', 'Error');
      INSERT INTO events (id, entity_type, entity_id, kind, from_state, to_state)
        VALUES ('ev-h', 'preprint', 'osfhr', 'withdrawn', 'published', 'withdrawn');
    `)
    for (const stmt of MIGRATION) sqlite.exec(stmt)
    const all = sqlite
      .prepare(
        `SELECT id, state, title, withdrawn_at, withdrawal_reason, removed_at, removal_category
         FROM preprints WHERE seq > 2 ORDER BY seq`,
      )
      .all()
    expect(all).toEqual([
      {
        id: 'rm001',
        state: 'withdrawn',
        title: 'Withdrawn preprint',
        withdrawn_at: '2026-11-01 10:00:00',
        withdrawal_reason: 'Court order',
        removed_at: '2026-11-01 10:00:00',
        removal_category: 'other',
      },
      {
        id: 'rm002',
        state: 'withdrawn',
        title: 'Taken down',
        withdrawn_at: '2026-11-03 10:00:00',
        withdrawal_reason: 'Copyright',
        removed_at: '2026-11-03 10:00:00',
        removal_category: 'other',
      },
      {
        id: 'osfwd',
        state: 'withdrawn',
        title: 'Withdrawn on OSF',
        withdrawn_at: '2025-01-01 10:00:00',
        withdrawal_reason: 'Error',
        removed_at: '2025-01-01 10:00:00',
        removal_category: 'osf',
      },
      {
        id: 'osfhr',
        state: 'withdrawn',
        title: 'Withdrawn here',
        withdrawn_at: '2026-11-10 10:00:00',
        withdrawal_reason: 'Error',
        removed_at: null,
        removal_category: null,
      },
    ])
    expect(
      sqlite
        .prepare(`SELECT DISTINCT state FROM preprint_versions WHERE preprint_id LIKE 'rm%'`)
        .all(),
    ).toEqual([{ state: 'withdrawn' }])
    // The unpurged one is found again with the status filter; the purged one is not.
    expect(sqlite.prepare('SELECT rowid FROM preprints_fts ORDER BY rowid').all()).toEqual([
      { rowid: 4 },
    ])
  })
})
