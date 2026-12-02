// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { publishSubmission } from './publish'
import { acceptedVersion, unpublishAccepted } from './unpublish'

let db: D1Database
let sqlite: DatabaseSync
let env: WorkerEnv

function submission(id: string, title: string, o: { preprintId?: string; version?: number } = {}) {
  sqlite
    .prepare(
      `INSERT INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract,
         license_id, language, file_hash, file_name, tags)
       VALUES (?, ?, ?, 'u-ada', 'accepted', ?, ?, 'cc-by', 'en', 'h', 'm.pdf', '["memory"]')`,
    )
    .run(id, o.preprintId ?? null, o.version ?? null, title, `Abstract of ${title}.`)
  sqlite
    .prepare(
      `INSERT INTO submission_authors (id, submission_id, position, name, user_id)
       VALUES (?, ?, 0, 'Ada Lovelace', 'u-ada'), (?, ?, 1, ?, NULL)`,
    )
    .run(`${id}-a`, id, `${id}-b`, id, `Coauthor ${id}`)
  sqlite.prepare(`INSERT INTO submission_subjects VALUES (?, 'sub-1')`).run(id)
}

const one = <T>(sql: string, ...p: (string | number)[]) => sqlite.prepare(sql).get(...p) as T
const count = (sql: string, ...p: (string | number)[]) =>
  (sqlite.prepare(sql).get(...p) as { n: number }).n

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  env = { DB: db, DOI_PREFIX: '10.21428' } as unknown as WorkerEnv
  sqlite
    .prepare(`INSERT INTO users (id, email, name) VALUES ('u-ada', 'ada@x.org', 'Ada')`)
    .run()
  sqlite
    .prepare(`INSERT OR REPLACE INTO licenses (id, name) VALUES ('cc-by', 'CC BY 4.0')`)
    .run()
  sqlite.prepare(`INSERT INTO subjects (id, name) VALUES ('sub-1', 'Cognition')`).run()
})

describe('taking back the accept of a new preprint', () => {
  it('takes the preprint out of the catalog as if it had never been public', async () => {
    submission('s1', 'First paper')
    const p = await publishSubmission(env, 's1')
    expect(count('SELECT count(*) n FROM version_dois WHERE preprint_id = ?', p.preprintId)).toBe(2)
    expect((await acceptedVersion(db, 's1'))?.doi).toBe('unsent')

    const r = await unpublishAccepted(env, 's1', { newPeople: p.newPeople })
    expect(r).toEqual({ preprintId: p.preprintId, version: 1, removedPreprint: true })
    for (const table of ['preprints', 'preprint_versions', 'preprint_authors', 'version_dois'])
      expect(
        count(
          `SELECT count(*) n FROM ${table} WHERE ${table === 'preprints' ? 'id' : 'preprint_id'} = ?`,
          p.preprintId,
        ),
      ).toBe(0)
    expect(count('SELECT count(*) n FROM preprints_fts')).toBe(0)
    // The people made for it went; the submission is as it was before Accept.
    expect(count('SELECT count(*) n FROM people')).toBe(0)
    expect(one('SELECT preprint_id, version FROM submissions WHERE id = ?', 's1')).toEqual({
      preprint_id: null,
      version: 1,
    })
    expect(count('SELECT count(*) n FROM submission_authors WHERE person_id IS NOT NULL')).toBe(0)
  })

  it('refuses once the DOI has gone to Doily, and changes nothing', async () => {
    submission('s1', 'First paper')
    const p = await publishSubmission(env, 's1')
    sqlite
      .prepare(`UPDATE version_dois SET mint_request = '{}' WHERE version_id = ?`)
      .run(p.versionId)
    expect((await acceptedVersion(db, 's1'))?.doi).toBe('sent')
    await expect(unpublishAccepted(env, 's1', {})).rejects.toThrow(/withdraw/)
    expect(count('SELECT count(*) n FROM preprints')).toBe(1)
  })

  it('waits while a sweep has the DOI in hand', async () => {
    submission('s1', 'First paper')
    const p = await publishSubmission(env, 's1')
    sqlite
      .prepare(`UPDATE version_dois SET claimed_at = datetime('now') WHERE version_id = ?`)
      .run(p.versionId)
    expect((await acceptedVersion(db, 's1'))?.doi).toBe('sending')
    await expect(unpublishAccepted(env, 's1', {})).rejects.toThrow()
  })
})

describe('taking back the accept of a new version', () => {
  async function twoVersions() {
    submission('s1', 'First paper')
    const v1 = await publishSubmission(env, 's1')
    // v1's DOI went out long ago.
    sqlite
      .prepare(`UPDATE version_dois SET doi = 'x/' || version_id, mint_request = '{}' WHERE preprint_id = ?`)
      .run(v1.preprintId)
    submission('s2', 'Second version', { preprintId: v1.preprintId, version: 2 })
    const v2 = await publishSubmission(env, 's2')
    return { v1, v2 }
  }

  it('puts the preprint back as it was before, from the snapshot the accept kept', async () => {
    const { v1, v2 } = await twoVersions()
    expect(one('SELECT title FROM preprints WHERE id = ?', v1.preprintId)).toEqual({
      title: 'Second version',
    })
    expect(v2.before?.row['title']).toBe('First paper')

    const r = await unpublishAccepted(env, 's2', { newPeople: v2.newPeople, before: v2.before })
    expect(r.removedPreprint).toBe(false)
    expect(
      one('SELECT title, current_version FROM preprints WHERE id = ?', v1.preprintId),
    ).toEqual({ title: 'First paper', current_version: 1 })
    expect(
      count('SELECT count(*) n FROM preprint_versions WHERE preprint_id = ?', v1.preprintId),
    ).toBe(1)
    expect(one('SELECT title FROM preprints_fts WHERE title MATCH ?', 'first')).toEqual({
      title: 'First paper',
    })
    expect(
      count('SELECT count(*) n FROM preprint_authors WHERE preprint_id = ?', v1.preprintId),
    ).toBe(2)
    // v1's DOI is untouched; the base goes out again with v1 as its latest.
    expect(count("SELECT count(*) n FROM version_dois WHERE doi LIKE 'x/%'")).toBe(2)
    expect(
      one('SELECT stale FROM version_dois WHERE version_id = ?', `base:${v1.preprintId}`),
    ).toEqual({ stale: 1 })
    // Version 2's own coauthor goes; v1's people stay.
    expect(count('SELECT count(*) n FROM people')).toBe(2)
  })

  it('goes back to the version before when the accept kept no snapshot', async () => {
    const { v1 } = await twoVersions()
    await unpublishAccepted(env, 's2', {})
    expect(
      one('SELECT title, current_version, author_count FROM preprints WHERE id = ?', v1.preprintId),
    ).toEqual({ title: 'First paper', current_version: 1, author_count: 2 })
  })
})
