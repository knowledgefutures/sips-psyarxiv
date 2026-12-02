// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createTestD1 } from '~/test/d1-sqlite'

const MIGRATION = readFileSync(
  join(import.meta.dirname, 'migrations/0046_osf_canceled.sql'),
  'utf8',
)

/** Migration 0046 on a small imported catalog: what was never posted becomes a canceled submission. */
function run() {
  const { sqlite } = createTestD1()
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, abstract, state, current_version, source, osf_submitter_id,
      withdrawn_at, withdrawal_reason) VALUES
      ('cnc22', 1, 'Never posted', 'A', 'withdrawn', 1, 'osf', 'osf:ada01', '2025-09-02 08:00:00', 'Wrong file'),
      ('wdr11', 2, 'Posted then withdrawn', 'B', 'withdrawn', 1, 'osf', 'osf:bob02', '2025-03-01 00:00:00', 'Error'),
      ('pub33', 3, 'Public', 'C', 'published', 1, 'osf', 'osf:cyy03', NULL, NULL),
      ('sfu44', 4, 'Latest canceled', 'D2', 'withdrawn', 2, 'osf', 'osf:dee04', '2026-03-19 00:00:00', 'Pulled v2'),
      ('ty68s', 5, 'Exception', 'E', 'published', 4, 'osf', 'osf:eve05', NULL, NULL),
      ('nat01', 6, 'Native', 'F', 'withdrawn', 1, 'native', NULL, '2026-11-01 00:00:00', 'Gone');
    INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, state, doi, posted_at,
      withdrawn_at, withdrawal_reason) VALUES
      ('cnc22_v1', 'cnc22', 1, 'Never posted', 'A', 'withdrawn', NULL, '2025-09-01 10:00:00', '2025-09-02 08:00:00', 'Wrong file'),
      ('wdr11_v1', 'wdr11', 1, 'Posted then withdrawn', 'B', 'withdrawn', '10.31234/osf.io/wdr11', '2025-01-01 00:00:00', '2025-03-01 00:00:00', 'Error'),
      ('pub33_v1', 'pub33', 1, 'Public', 'C', 'published', '10.31234/osf.io/pub33_v1', '2025-02-01 00:00:00', NULL, NULL),
      ('pub33_v2', 'pub33', 2, 'Public v2', 'C2', 'withdrawn', NULL, '2025-09-03 00:00:00', '2025-09-03 08:00:00', 'Oops'),
      ('sfu44_v1', 'sfu44', 1, 'Latest canceled', 'D1', 'withdrawn', '10.31234/osf.io/sfu44_v1', '2025-09-08 00:00:00', '2025-09-08 16:37:31', 'First'),
      ('sfu44_v2', 'sfu44', 2, 'Latest canceled v2', 'D2', 'withdrawn', NULL, '2026-03-01 00:00:00', '2026-03-19 00:00:00', 'Pulled v2'),
      ('ty68s_v4', 'ty68s', 4, 'Exception', 'E', 'withdrawn', NULL, '2026-07-14 00:00:00', '2026-09-02 00:00:00', 'Fix'),
      ('nat01_v1', 'nat01', 1, 'Native', 'F', 'withdrawn', NULL, '2026-10-01 00:00:00', '2026-11-01 00:00:00', 'Gone');
    INSERT INTO version_authors (version_id, position, person_id, name) VALUES
      ('cnc22_v1', 0, 'osf:ada01', 'Ada Lovelace'), ('pub33_v2', 0, 'osf:cyy03', 'Cy Young');
    INSERT INTO version_subjects (version_id, subject_id) VALUES ('cnc22_v1', 'sub-a');
    INSERT INTO preprint_authors (preprint_id, position, person_id) VALUES ('cnc22', 0, 'osf:ada01');
    INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject) VALUES
      (1, 'Never posted', 'A', 'Ada Lovelace', '', ''), (3, 'Public', 'C', 'Cy Young', '', '');
    INSERT INTO withdrawal_requests (id, preprint_id, requester_id, reason, state, source, created_at)
      VALUES ('req1', 'cnc22', 'osf:ada01', 'Wrong file', 'approved', 'osf', '2025-09-02 07:00:00');
    INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, data, created_at) VALUES
      ('e1', 'preprint', 'cnc22', 'osf:ada01', 'osf_submit', 'initial', 'pending',
        '{"source":"osf","version":1,"osfVersion":"cnc22_v1"}', '2025-09-01 10:00:00'),
      ('e2', 'preprint', 'pub33', 'osf:cyy03', 'osf_withdraw', 'pending', 'withdrawn',
        '{"source":"osf","version":2,"osfVersion":"pub33_v2"}', '2025-09-03 08:00:00'),
      ('e3', 'preprint', 'pub33', 'osf:mod01', 'osf_accept', 'pending', 'accepted',
        '{"source":"osf","version":1,"osfVersion":"pub33_v1"}', '2025-02-01 00:00:00'),
      ('e4', 'withdrawal', 'req1', 'osf:ada01', 'requested', 'pending', 'pending', NULL, '2025-09-02 07:00:00');
    INSERT INTO osf_metrics (osf_id, preprint_id, version, views, downloads, captured_at) VALUES
      ('cnc22_v1', 'cnc22', 1, 5, 1, '2026-11-12'), ('pub33_v1', 'pub33', 1, 50, 10, '2026-11-12');
  `)
  for (const stmt of MIGRATION.split('--> statement-breakpoint')) if (stmt.trim()) sqlite.exec(stmt)
  const all = (sql: string) => sqlite.prepare(sql).all() as Record<string, unknown>[]
  return { all }
}

describe('migration 0046: OSF submissions pulled before a decision', () => {
  it('takes a never-posted preprint out of the catalog as a canceled submission', () => {
    const { all } = run()
    expect(all(`SELECT id FROM preprints ORDER BY seq`).map((r) => r.id)).toEqual([
      'wdr11',
      'pub33',
      'sfu44',
      'ty68s',
      'nat01',
    ])
    expect(all(`SELECT rowid FROM preprints_fts`).map((r) => r.rowid)).toEqual([3])
    expect(all(`SELECT * FROM preprint_authors`)).toEqual([])
    expect(all(`SELECT osf_id FROM osf_metrics`).map((r) => r.osf_id)).toEqual(['pub33_v1'])
    const [s] = all(`SELECT * FROM submissions WHERE id = 'osf-cnc22_v1'`)
    expect(s).toMatchObject({
      preprint_id: null,
      version: 1,
      state: 'canceled',
      source: 'osf',
      submitter_id: 'osf:ada01',
      title: 'Never posted',
      abstract: 'A',
      submitted_at: '2025-09-01 10:00:00',
      decided_at: '2025-09-02 08:00:00',
    })
    expect(all(`SELECT name FROM submission_authors WHERE submission_id = 'osf-cnc22_v1'`)).toEqual(
      [{ name: 'Ada Lovelace' }],
    )
    expect(all(`SELECT subject_id FROM submission_subjects`)).toEqual([{ subject_id: 'sub-a' }])
    // Its history moves with it, and its OSF "withdrawal request" becomes the cancellation.
    expect(
      all(`SELECT id, kind, to_state, public_message FROM events
           WHERE entity_type = 'submission' AND entity_id = 'osf-cnc22_v1' ORDER BY created_at`),
    ).toEqual([
      { id: 'e1', kind: 'osf_submit', to_state: 'pending', public_message: null },
      {
        id: 'osf-req-cancel-req1',
        kind: 'canceled',
        to_state: 'canceled',
        public_message: 'Wrong file',
      },
    ])
    expect(all(`SELECT * FROM withdrawal_requests`)).toEqual([])
    expect(all(`SELECT * FROM events WHERE entity_type = 'withdrawal'`)).toEqual([])
  })

  it('takes a canceled later version out of a preprint that stays', () => {
    const { all } = run()
    expect(all(`SELECT id FROM preprint_versions WHERE preprint_id = 'pub33'`)).toEqual([
      { id: 'pub33_v1' },
    ])
    expect(all(`SELECT preprint_id, state FROM submissions WHERE id = 'osf-pub33_v2'`)).toEqual([
      { preprint_id: 'pub33', state: 'canceled' },
    ])
    // Not counted as a withdrawal in the decision history.
    expect(all(`SELECT entity_type, entity_id, to_state FROM events WHERE id = 'e2'`)).toEqual([
      { entity_type: 'submission', entity_id: 'osf-pub33_v2', to_state: 'canceled' },
    ])
    expect(all(`SELECT entity_type FROM events WHERE id = 'e3'`)).toEqual([
      { entity_type: 'preprint' },
    ])
  })

  it('a preprint whose latest version was canceled takes the latest one left', () => {
    const { all } = run()
    expect(
      all(`SELECT current_version, title, abstract, state, withdrawn_at, withdrawal_reason
           FROM preprints WHERE id = 'sfu44'`),
    ).toEqual([
      {
        current_version: 1,
        title: 'Latest canceled',
        abstract: 'D1',
        state: 'withdrawn',
        withdrawn_at: '2025-09-08 16:37:31',
        withdrawal_reason: 'First',
      },
    ])
  })

  it('leaves posted withdrawals, the one posted version with no DOI, and native preprints', () => {
    const { all } = run()
    expect(
      all(`SELECT id, state FROM preprint_versions
           WHERE id IN ('wdr11_v1', 'ty68s_v4', 'nat01_v1', 'sfu44_v1') ORDER BY id`),
    ).toEqual([
      { id: 'nat01_v1', state: 'withdrawn' },
      { id: 'sfu44_v1', state: 'withdrawn' },
      { id: 'ty68s_v4', state: 'withdrawn' },
      { id: 'wdr11_v1', state: 'withdrawn' },
    ])
    expect(all(`SELECT count(*) AS n FROM submissions`)).toEqual([{ n: 3 }])
    expect(all(`SELECT name FROM sqlite_master WHERE name = '_canceled'`)).toEqual([])
  })
})
