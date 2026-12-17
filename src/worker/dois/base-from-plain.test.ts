// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { requestBaseDoi } from './sync'

describe('a base for an OSF-era preprint whose plain DOI is version 1’s', () => {
  it('moves the plain DOI to the base and asks for a _v1, once', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source)
        VALUES ('abcde', 1, 'T', 'published', 2, 'osf');
      INSERT INTO preprint_versions (id, preprint_id, version, title, doi, state, language)
        VALUES ('abcde_v1', 'abcde', 1, 'T', '10.31234/osf.io/abcde', 'published', 'en'),
               ('abcde_v2', 'abcde', 2, 'T', NULL, 'published', 'en');
      INSERT INTO version_authors (version_id, position, person_id, name)
        VALUES ('abcde_v1', 0, 'p', 'A'), ('abcde_v2', 0, 'p', 'A');
      INSERT INTO version_dois (version_id, preprint_id, version, kind, doi, deposit_id, status, stale, mode)
        VALUES ('abcde_v1', 'abcde', 1, 'version', '10.31234/osf.io/abcde', 'dep-1', 'registered', 0, 'live');
    `)
    const env = { DOI_PREFIX: '10.31234' }
    await d1.batch(requestBaseDoi(d1, env, { preprintId: 'abcde', fromOsf: true }))
    const rows = () =>
      sqlite
        .prepare(
          'SELECT version_id, kind, version, doi, deposit_id, stale FROM version_dois ORDER BY version_id',
        )
        .all()
    expect(rows()).toEqual([
      {
        version_id: 'abcde_v1',
        kind: 'version',
        version: 1,
        doi: null,
        deposit_id: null,
        stale: 1,
      },
      {
        version_id: 'abcde_v2',
        kind: 'version',
        version: 2,
        doi: null,
        deposit_id: null,
        stale: 1,
      },
      {
        version_id: 'base:abcde',
        kind: 'base',
        version: 0,
        doi: '10.31234/osf.io/abcde',
        deposit_id: 'dep-1',
        stale: 1,
      },
    ])
    // Again: nothing more moves.
    await d1.batch(requestBaseDoi(d1, env, { preprintId: 'abcde', fromOsf: true }))
    expect(rows()).toHaveLength(3)
  })
})
