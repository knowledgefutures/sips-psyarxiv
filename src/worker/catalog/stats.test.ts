// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { computeStats, isCurrentStats } from './stats'

let db: D1Database
let sqlite: DatabaseSync

/**
 * Five published preprints over 2020 and 2021 and one withdrawn. Subjects are three levels:
 * Cognition > Memory > Working memory, and Social. One preprint is filed under a leaf only (as
 * a submission here is), another under the whole path (as OSF's are).
 */
beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite.exec(`
    INSERT OR REPLACE INTO licenses (id, name, short_name) VALUES ('by', 'CC BY 4.0', 'CC BY'), ('cc0', 'CC0 1.0', 'CC0');
    INSERT INTO subjects (id, name, parent_id, depth, position) VALUES
      ('s-cog', 'Cognition', NULL, 0, 0), ('s-mem', 'Memory', 's-cog', 1, 0),
      ('s-wm', 'Working memory', 's-mem', 2, 0), ('s-soc', 'Social', NULL, 0, 1);
    INSERT INTO preprints (id, seq, title, state, current_version, first_posted_at, license_id, publication_doi, data_status, prereg_status) VALUES
      ('aaaaa', 1, 'A', 'published', 1, '2020-03-01 10:00:00', 'by', '10.1/x', 'available', 'no'),
      ('bbbbb', 2, 'B', 'published', 2, '2020-09-01 10:00:00', 'cc0', NULL, 'available', 'available'),
      ('ccccc', 3, 'C', 'published', 1, '2020-11-01 10:00:00', NULL, NULL, NULL, NULL),
      ('ddddd', 4, 'D', 'published', 1, '2021-05-01 10:00:00', 'by', NULL, 'not_applicable', 'no'),
      ('eeeee', 5, 'E', 'published', 1, NULL, 'by', NULL, NULL, NULL),
      ('fffff', 6, 'F', 'withdrawn', 1, '2021-01-01 10:00:00', 'by', NULL, 'available', NULL);
    INSERT INTO preprint_subjects (preprint_id, subject_id) VALUES
      ('aaaaa', 's-wm'),
      ('bbbbb', 's-cog'), ('bbbbb', 's-mem'), ('bbbbb', 's-wm'),
      ('ccccc', 's-soc'), ('ddddd', 's-mem'), ('ddddd', 's-soc'), ('fffff', 's-cog');
  `)
})

describe('computeStats', () => {
  it('counts each year’s statements, journal links, and revisions', async () => {
    const s = await computeStats(db)
    expect(s.byYear).toEqual([
      {
        year: 2020,
        count: 3,
        withPublicationDoi: 1,
        revised: 1,
        data: { available: 2, no: 0, notApplicable: 0, unanswered: 1 },
        prereg: { available: 1, no: 1, notApplicable: 0, unanswered: 1 },
      },
      {
        year: 2021,
        count: 1,
        withPublicationDoi: 0,
        revised: 0,
        data: { available: 0, no: 0, notApplicable: 1, unanswered: 0 },
        prereg: { available: 0, no: 1, notApplicable: 0, unanswered: 0 },
      },
    ])
  })

  it('counts a preprint once under each subject above its tags, to the second level', async () => {
    const { subjectsByYear } = await computeStats(db)
    expect(subjectsByYear.years).toEqual([2020, 2021])
    expect(subjectsByYear.subjects.map((x) => [x.name, x.count])).toEqual([
      ['Cognition', 3],
      ['Memory', 3],
      ['Social', 2],
    ])
    expect(subjectsByYear.counts).toEqual({ 's-cog': [2, 1], 's-mem': [2, 1], 's-soc': [1, 1] })
  })

  it('splits licenses by year, most used first, with none recorded last', async () => {
    const { licensesByYear } = await computeStats(db)
    expect(licensesByYear.licenses).toEqual([
      { id: 'by', name: 'CC BY' },
      { id: 'cc0', name: 'CC0' },
      { id: null, name: 'Not recorded' },
    ])
    expect(licensesByYear.counts).toEqual({ by: [1, 1], cc0: [1, 0], none: [1, 0] })
  })

  it('keeps the fields earlier clients read', async () => {
    const s = await computeStats(db)
    expect(s.totals).toMatchObject({ published: 5, withdrawn: 1 })
    expect(s.topSubjects).toEqual([
      { id: 's-cog', name: 'Cognition', count: 3 },
      { id: 's-soc', name: 'Social', count: 2 },
    ])
    expect(s.monthly).toHaveLength(4)
    expect(isCurrentStats(s)).toBe(true)
    expect(isCurrentStats({ totals: {}, byYear: [] })).toBe(false)
  })
})
