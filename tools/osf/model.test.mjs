// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../src/test/d1-sqlite'
import { getPreprint } from '../../src/worker/catalog/search'
import { osfHistory } from '../../src/worker/moderation/osf'
import {
  CLEAR_IMPORT,
  groupWorks,
  moderationStatsOf,
  HOLD_LOCAL,
  PEOPLE_INSERT,
  PEOPLE_UPSERT,
  peopleRegistry,
  permissionRows,
  q,
  RESTORE_LOCAL,
  row,
  submissionSql,
  SUBMISSION_AUTHOR_INSERT,
  SUBMISSION_INSERT,
  VERSION_AUTHOR_INSERT,
  VERSION_METADATA_COLUMNS,
  VERSION_SUBJECT_INSERT,
  versionMetadataSql,
  versionRecord,
  versionRecordSql,
  versionSubmission,
} from './model.mjs'

// --- A scrape in small: records shaped as OSF's API returns them -----------------------

const ada = {
  attributes: { index: 0, bibliographic: true, permission: 'admin' },
  relationships: { users: { data: { id: 'ada01' } } },
  embeds: {
    users: {
      data: {
        id: 'ada01',
        attributes: {
          full_name: 'Ada Lovelace',
          given_name: 'Ada',
          family_name: 'Lovelace',
          date_registered: '2015-03-01T10:00:00.000000',
          // Her employer now, not where she was when she wrote v1.
          employment: [{ institution: 'Employer Now', ongoing: true }],
          external_identity: { ORCID: { id: '0000-0002-1825-0097', status: 'VERIFIED' } },
        },
      },
    },
  },
}
const bob = {
  attributes: { index: 1, bibliographic: true, unregistered_contributor: 'Bob Typed' },
  relationships: { users: { data: { id: 'bob02' } } },
  embeds: { users: { errors: [{ meta: { full_name: 'Robert' } }] } },
}
const cy = {
  attributes: { index: 1, bibliographic: true },
  relationships: { users: { data: { id: 'cyy03' } } },
  embeds: { users: { data: { id: 'cyy03', attributes: { full_name: 'Cy Young' } } } },
}
const helper = {
  attributes: { index: 2, bibliographic: false },
  relationships: { users: { data: { id: 'hlp04' } } },
  embeds: { users: { data: { id: 'hlp04', attributes: { full_name: 'Not An Author' } } } },
}

function version(id, o) {
  return {
    id,
    attributes: {
      version: Number(id.split('_v')[1]),
      reviews_state: o.state,
      title: o.title,
      description: o.abstract,
      date_created: o.created,
      date_published: o.state === 'accepted' || o.state === 'withdrawn' ? o.created : null,
      date_modified: o.created,
      has_coi: o.coi ?? false,
      conflict_of_interest_statement: o.coiStatement ?? null,
      has_data_links: o.data ? 'available' : 'no',
      data_links: o.data ? [o.data] : [],
      has_prereg_links: 'not_applicable',
      prereg_links: [],
      tags: o.tags,
      subjects: [o.subjects.map((s) => ({ id: s }))],
    },
    relationships: { license: { data: { id: o.license } } },
    embeds: { contributors: { data: o.contributors } },
  }
}

const versions = [
  version('abc12_v1', {
    state: 'accepted',
    title: 'First',
    abstract: 'First abstract.',
    created: '2024-05-01T10:00:00.000000',
    license: 'lic-by',
    tags: ['one'],
    subjects: ['sub-a'],
    data: 'https://data.example/1',
    contributors: [ada, bob, helper],
  }),
  version('abc12_v2', {
    state: 'accepted',
    title: 'Second',
    abstract: 'Second abstract.',
    created: '2025-03-01T10:00:00.000000',
    license: 'lic-cc0',
    tags: ['two'],
    subjects: ['sub-b'],
    coi: true,
    coiStatement: 'Funded by B.',
    contributors: [ada, cy],
  }),
  version('abc12_v3', {
    state: 'rejected',
    title: 'Third',
    abstract: 'Third abstract.',
    created: '2025-09-01T10:00:00.000000',
    license: 'lic-cc0',
    tags: [],
    subjects: [],
    contributors: [ada],
  }),
  version('xyz99_v1', {
    state: 'withdrawn',
    title: 'Taken back',
    abstract: 'Gone.',
    created: '2023-01-01T10:00:00.000000',
    license: 'lic-by',
    tags: [],
    subjects: ['sub-a'],
    contributors: [ada],
  }),
]

const actions = {
  abc12_v1: [
    {
      attributes: { trigger: 'submit', date_created: '2024-04-30T09:00:00.000000' },
      relationships: { creator: { data: { id: 'ada01' } } },
    },
    {
      attributes: { trigger: 'accept', date_created: '2024-05-01T10:00:00.000000' },
      relationships: { creator: { data: { id: 'mod01' } } },
    },
  ],
  abc12_v3: [
    {
      attributes: { trigger: 'reject', date_created: '2025-09-02T10:00:00.000000' },
      relationships: { creator: { data: { id: 'mod01' } } },
    },
  ],
}

/** What build.mjs does with each version, on the fixture. */
function build() {
  const registry = peopleRegistry()
  const { catalog, history } = groupWorks(versions)
  const subjectsOf = (v) => v.attributes.subjects.flat().map((s) => s.id)
  const records = catalog.flatMap((w) =>
    w.versions.map((v) => ({
      work: w,
      v,
      record: versionRecord(v, {
        authors: registry.authorsOf(v),
        subjects: subjectsOf(v),
        people: registry.people,
      }),
    })),
  )
  const subs = history.map((h) =>
    versionSubmission(h.v, {
      preprintId: h.workIsPublic ? 'abc12' : null,
      submitter: 'osf:ada01',
      actions: actions[h.v.id],
      authors: registry.authorsOf(h.v),
      subjects: subjectsOf(h.v),
      people: registry.people,
    }),
  )
  return { registry, catalog, history, records, subs }
}

describe('each OSF version', () => {
  it('groups public versions by work and keeps the rest as history', () => {
    const { catalog, history } = build()
    expect(catalog.map((w) => [w.id, w.versions.map((v) => v.id), w.current.id])).toEqual([
      ['abc12', ['abc12_v1', 'abc12_v2'], 'abc12_v2'],
      ['xyz99', ['xyz99_v1'], 'xyz99_v1'],
    ])
    expect(history.map((h) => [h.v.id, h.workIsPublic])).toEqual([['abc12_v3', true]])
  })

  it('a public version keeps its own abstract, contributors, license, subjects and statements', () => {
    const { records } = build()
    const [v1, v2] = records.map((r) => r.record)
    expect(v1.metadata).toEqual({
      abstract: 'First abstract.',
      licenseId: 'lic-by',
      hasCoi: false,
      coiStatement: null,
      dataStatus: 'available',
      dataLinks: ['https://data.example/1'],
      preregStatus: 'not_applicable',
      preregLinks: [],
      tags: ['one'],
    })
    expect(
      v1.authors.map((a) => [a.versionId, a.position, a.name, a.givenName, a.familyName, a.orcid]),
    ).toEqual([
      ['abc12_v1', 0, 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097'],
      // The name typed on the paper; no parts are known for it.
      ['abc12_v1', 1, 'Bob Typed', null, null, null],
    ])
    expect(v1.subjects).toEqual([{ versionId: 'abc12_v1', subjectId: 'sub-a' }])
    expect(v2.metadata).toMatchObject({
      abstract: 'Second abstract.',
      licenseId: 'lic-cc0',
      hasCoi: true,
      coiStatement: 'Funded by B.',
      tags: ['two'],
    })
    expect(v2.authors.map((a) => a.personId)).toEqual(['osf:ada01', 'osf:cyy03'])
  })

  it('a rejected version is history, with its abstract; no public version is a submission', () => {
    const { subs } = build()
    expect(subs.map((s) => s.submission.id)).toEqual(['osf-abc12_v3'])
    expect(subs[0].submission).toMatchObject({
      state: 'rejected',
      abstract: 'Third abstract.',
      decidedAt: '2025-09-02 10:00:00',
      decidedBy: 'osf:mod01',
    })
  })

  it('a version pulled from the queue before a decision is a canceled submission', () => {
    const v = (id, version, state, published, withdrawn = null) => ({
      id,
      attributes: {
        version,
        reviews_state: state,
        date_published: published,
        date_withdrawn: withdrawn,
        date_created: '2025-09-01T10:00:00.000000',
        title: id,
      },
      relationships: {},
    })
    const { catalog, history } = groupWorks([
      // Posted, then withdrawn: a withdrawn preprint.
      v('wdr11_v1', 1, 'withdrawn', '2025-01-01T00:00:00.000000'),
      // Never posted: not a preprint at all.
      v('cnc22_v1', 1, 'withdrawn', null, '2025-09-02T08:00:00.000000'),
      // A public work with a later version pulled from the queue.
      v('pub33_v1', 1, 'accepted', '2025-02-01T00:00:00.000000'),
      v('pub33_v2', 2, 'withdrawn', null, '2025-09-03T08:00:00.000000'),
    ])
    expect(catalog.map((w) => [w.id, w.versions.map((x) => x.id)])).toEqual([
      ['wdr11', ['wdr11_v1']],
      ['pub33', ['pub33_v1']],
    ])
    expect(history.map((h) => [h.v.id, h.workIsPublic])).toEqual([
      ['cnc22_v1', false],
      ['pub33_v2', true],
    ])
    const sub = versionSubmission(history[0].v, { authors: [], subjects: [], people: new Map() })
    expect(sub.submission).toMatchObject({
      id: 'osf-cnc22_v1',
      state: 'canceled',
      decidedAt: '2025-09-02 08:00:00',
      decidedBy: null,
    })
  })

  it('gives each author the institution on their OSF profile, on every version', () => {
    const { registry, records, subs } = build()
    expect(registry.people.get('osf:ada01').affiliation).toBe('Employer Now')
    const authors = [...records.flatMap((r) => r.record.authors), ...subs.flatMap((s) => s.authors)]
    const adas = authors.filter((a) => a.personId === 'osf:ada01')
    expect(adas.length).toBeGreaterThan(1)
    expect(adas.every((a) => a.affiliation === 'Employer Now')).toBe(true)
    // No profile, or none on it: no affiliation.
    expect(
      authors.filter((a) => a.personId !== 'osf:ada01').every((a) => a.affiliation === null),
    ).toBe(true)
  })
})

// --- Loading it, as load.mjs does --------------------------------------------------------

const VOCABULARY = `
  INSERT OR REPLACE INTO licenses (id, name, short_name) VALUES ('lic-by', 'CC BY 4.0', 'CC BY 4.0'), ('lic-cc0', 'CC0 1.0', 'CC0 1.0');
  INSERT OR IGNORE INTO subjects (id, name, depth, position) VALUES ('sub-a', 'A', 0, 0), ('sub-b', 'B', 0, 1);
`

/** The fixture's rows, as build.mjs writes them (only `abc12`, the work with history). */
function importSql() {
  const { records, subs } = build()
  const mine = records.filter((r) => r.work.id === 'abc12')
  const recordRows = mine.map((r) => versionRecordSql(r.record))
  const subRows = subs.map(submissionSql)
  const versionRows = mine.map(({ v, record }) =>
    row(
      q(v.id),
      q('abc12'),
      v.attributes.version,
      q(v.attributes.title),
      q(v.id),
      ...versionMetadataSql(record.metadata),
    ),
  )
  return `
    ${PEOPLE_INSERT} VALUES
      ('osf:ada01', 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097', NULL, 1, 'Employer Now', NULL),
      ('osf:bob02', 'Bob Typed', NULL, NULL, NULL, NULL, 0, NULL, NULL),
      ('osf:cyy03', 'Cy Young', NULL, NULL, NULL, NULL, 0, NULL, NULL)
      ${PEOPLE_UPSERT};
    INSERT INTO preprints (id, seq, title, abstract, state, current_version, license_id, source, osf_submitter_id)
      VALUES ('abc12', 1, 'Second', 'Second abstract.', 'published', 2, 'lic-cc0', 'osf', 'osf:ada01');
    INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('abc12', 'osf:ada01', 0), ('abc12', 'osf:cyy03', 1);
    INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject) VALUES (1, 'Second', 'Second abstract.', 'Ada Lovelace; Cy Young', 'two', 'B');
    INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id, ${VERSION_METADATA_COLUMNS})
      VALUES ${versionRows.join(',\n')};
    ${VERSION_AUTHOR_INSERT} VALUES ${recordRows.flatMap((r) => r.authors).join(',\n')};
    ${VERSION_SUBJECT_INSERT} VALUES ${recordRows.flatMap((r) => r.subjects).join(',\n')};
    ${SUBMISSION_INSERT} VALUES ${subRows.map((r) => r.submission).join(',\n')};
    ${SUBMISSION_AUTHOR_INSERT} VALUES ${subRows.flatMap((r) => r.authors).join(',\n')};
  `
}

/** One run of the load: the clear, the import's rows, the restore. */
function runImport(sqlite) {
  for (const sql of CLEAR_IMPORT) sqlite.exec(sql)
  sqlite.exec(importSql())
  for (const sql of RESTORE_LOCAL) sqlite.exec(sql)
}

describe('the import, loaded', () => {
  function load() {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(VOCABULARY)
    runImport(sqlite)
    return { d1, sqlite }
  }

  it("each version's page reads its own record", async () => {
    const { d1 } = load()
    const rec = await getPreprint({ DB: d1 }, 'abc12')
    const v1 = rec.versions.find((v) => v.version === 1)
    expect(v1.abstract).toBe('First abstract.')
    expect(v1.metadata.authors.map((a) => [a.id, a.name, a.affiliation, a.orcidVerified])).toEqual([
      ['osf:ada01', 'Ada Lovelace', 'Employer Now', true],
      ['osf:bob02', 'Bob Typed', null, false],
    ])
    expect(v1.metadata.license).toEqual({ id: 'lic-by', name: 'CC BY 4.0' })
    expect(v1.metadata.subjects).toEqual([{ id: 'sub-a', name: 'A' }])
    expect(rec.authors.map((a) => a.name)).toEqual(['Ada Lovelace', 'Cy Young'])
  })

  it('history feeds the trust signals: the rejection counts', async () => {
    const { d1 } = load()
    const h = await osfHistory({ DB: d1 }, 'osf:ada01', 'osf-submitter')
    expect(h).toMatchObject({ rejected: 1, pendingOnOsf: 0 })
    expect(h.recent.filter((r) => r.kind === 'rejected').map((r) => r.id)).toEqual(['osf-abc12_v3'])
  })
})

describe('a re-import keeps what was done here', () => {
  /**
   * After a first import: Ada claimed `abc12` and posted v3 here (by her and Dee, at Uni Z, under
   * CC BY, with a journal article), and staff withdrew `rm001`, another imported preprint, with
   * its files removed, and purged it.
   */
  function afterLocalChanges() {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(VOCABULARY)
    runImport(sqlite)
    sqlite.exec(`
      INSERT INTO users (id, email, name) VALUES ('u-ada', 'ada@example.org', 'Ada');
      INSERT INTO people (id, name, user_id) VALUES ('p-dee', 'Dee Day', NULL);
      UPDATE people SET user_id = 'u-ada' WHERE id = 'osf:ada01';
      UPDATE preprints SET submitter_id = 'u-ada', publication_doi = '10.9999/journal',
        base_doi = '10.31234/abc12', title = 'Third, here', abstract = 'Third abstract, here.',
        current_version = 3, license_id = 'lic-by', author_count = 2, first_author = 'Ada Lovelace'
        WHERE id = 'abc12';
      INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, posted_at, license_id, tags)
        VALUES ('v-here', 'abc12', 3, 'Third, here', 'Third abstract, here.', '2026-11-20 10:00:00', 'lic-by', '["three"]');
      INSERT INTO version_authors (version_id, position, person_id, name, affiliation)
        VALUES ('v-here', 0, 'osf:ada01', 'Ada Lovelace', 'Uni Z'), ('v-here', 1, 'p-dee', 'Dee Day', 'Uni Z');
      INSERT INTO version_subjects (version_id, subject_id) VALUES ('v-here', 'sub-a');
      INSERT INTO preprints (id, seq, title, state, current_version, source, withdrawn_at, withdrawal_reason, removed_at, removal_category, purged_at)
        VALUES ('rm001', 2, 'Withdrawn preprint', 'withdrawn', 1, 'osf', '2026-11-01 10:00:00', 'Court order', '2026-11-01 10:00:00', 'legal', '2026-11-02 10:00:00');
    `)
    return { d1, sqlite }
  }

  it('a version accepted here stays the current one, with its own authors and search entry', async () => {
    const { d1, sqlite } = afterLocalChanges()
    runImport(sqlite)
    const rec = await getPreprint({ DB: d1 }, 'abc12')
    expect(rec.versions.map((v) => v.version)).toEqual([3, 2, 1])
    expect(rec).toMatchObject({
      version: 3,
      title: 'Third, here',
      license: { id: 'lic-by' },
      publicationDoi: '10.9999/journal',
      baseDoi: '10.31234/abc12',
    })
    expect(rec.authors.map((a) => [a.name, a.affiliation])).toEqual([
      ['Ada Lovelace', 'Uni Z'],
      ['Dee Day', 'Uni Z'],
    ])
    expect(
      sqlite.prepare(`SELECT author, tag, subject FROM preprints_fts WHERE rowid = 1`).all(),
    ).toEqual([{ author: 'Ada Lovelace; Dee Day', tag: 'three', subject: 'A' }])
    expect(sqlite.prepare(`SELECT submitter_id FROM preprints WHERE id = 'abc12'`).get()).toEqual({
      submitter_id: 'u-ada',
    })
  })

  it('runs again the same way, and leaves no table behind', () => {
    const { sqlite } = afterLocalChanges()
    runImport(sqlite)
    runImport(sqlite)
    expect(
      sqlite
        .prepare(`SELECT current_version, submitter_id FROM preprints WHERE id = 'abc12'`)
        .get(),
    ).toEqual({ current_version: 3, submitter_id: 'u-ada' })
    // The person keeps their account: a claim is not undone.
    expect(sqlite.prepare(`SELECT user_id FROM people WHERE id = 'osf:ada01'`).get()).toEqual({
      user_id: 'u-ada',
    })
    expect(
      sqlite.prepare(`SELECT name FROM sqlite_master WHERE name = 'import_keep'`).all(),
    ).toEqual([])
  })

  it('a load that fails partway and is run again keeps them all the same', () => {
    const { sqlite } = afterLocalChanges()
    // The first run stops after the rows are in, before the restore; then a whole second run.
    for (const sql of CLEAR_IMPORT) sqlite.exec(sql)
    sqlite.exec(importSql())
    sqlite.exec(`INSERT INTO preprints (id, seq, title, state, current_version, source)
      VALUES ('rm001', 2, 'Back from OSF', 'published', 1, 'osf');`)
    for (const sql of CLEAR_IMPORT) sqlite.exec(sql)
    sqlite.exec(importSql())
    sqlite.exec(`INSERT INTO preprints (id, seq, title, state, current_version, source)
      VALUES ('rm001', 2, 'Back from OSF', 'published', 1, 'osf');`)
    for (const sql of RESTORE_LOCAL) sqlite.exec(sql)
    expect(
      sqlite
        .prepare(
          `SELECT current_version, submitter_id, base_doi, publication_doi FROM preprints WHERE id = 'abc12'`,
        )
        .get(),
    ).toEqual({
      current_version: 3,
      submitter_id: 'u-ada',
      base_doi: '10.31234/abc12',
      publication_doi: '10.9999/journal',
    })
    expect(
      sqlite
        .prepare(
          `SELECT state, withdrawal_reason, removal_category FROM preprints WHERE id = 'rm001'`,
        )
        .get(),
    ).toEqual({ state: 'withdrawn', withdrawal_reason: 'Court order', removal_category: 'legal' })
  })

  it('while the load runs, a withdrawn preprint stays withdrawn and a claim stays', () => {
    const { sqlite } = afterLocalChanges()
    for (const sql of CLEAR_IMPORT) sqlite.exec(sql)
    // One file of the load, as build.mjs writes it: rows from OSF, then `HOLD_LOCAL`.
    sqlite.exec(importSql())
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source)
        VALUES ('rm001', 2, 'Back from OSF', 'published', 1, 'osf');
      INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id)
        VALUES ('rm001_v1', 'rm001', 1, 'Back from OSF', 'rm001_v1');
    `)
    for (const sql of HOLD_LOCAL) sqlite.exec(sql)
    expect(
      sqlite.prepare(`SELECT state, removed_at FROM preprints WHERE id = 'rm001'`).get(),
    ).toEqual({ state: 'withdrawn', removed_at: '2026-11-01 10:00:00' })
    expect(
      sqlite.prepare(`SELECT state FROM preprint_versions WHERE preprint_id = 'rm001'`).get(),
    ).toEqual({ state: 'withdrawn' })
    expect(
      sqlite.prepare(`SELECT submitter_id, base_doi FROM preprints WHERE id = 'abc12'`).get(),
    ).toEqual({ submitter_id: 'u-ada', base_doi: '10.31234/abc12' })
    // The rest of the load is still to come: the kept copy is there for it.
    expect(sqlite.prepare(`SELECT count(*) AS n FROM import_keep`).get()).toEqual({ n: 2 })
  })

  it('a withdrawal with files removed made here stands, unpurged for staff to purge again', () => {
    const { sqlite } = afterLocalChanges()
    for (const sql of CLEAR_IMPORT) sqlite.exec(sql)
    // OSF still lists it, so the import brings it back as published.
    sqlite.exec(importSql())
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state, current_version, source)
        VALUES ('rm001', 2, 'Back from OSF', 'published', 1, 'osf');
      INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id)
        VALUES ('rm001_v1', 'rm001', 1, 'Back from OSF', 'rm001_v1');
    `)
    for (const sql of RESTORE_LOCAL) sqlite.exec(sql)
    expect(
      sqlite
        .prepare(
          `SELECT state, withdrawal_reason, removed_at, removal_category, purged_at
           FROM preprints WHERE id = 'rm001'`,
        )
        .get(),
    ).toEqual({
      state: 'withdrawn',
      withdrawal_reason: 'Court order',
      removed_at: '2026-11-01 10:00:00',
      removal_category: 'legal',
      purged_at: null,
    })
    expect(
      sqlite.prepare(`SELECT state FROM preprint_versions WHERE preprint_id = 'rm001'`).get(),
    ).toEqual({ state: 'withdrawn' })
  })
})

describe('OSF permissions', () => {
  const contributor = (user, permission, extra = {}) => ({
    attributes: { permission, bibliographic: true, unregistered_contributor: null, ...extra },
    relationships: { users: { data: { id: user } } },
  })
  it("takes every registered contributor's permission on the current version, the highest once", () => {
    const current = { id: 'qup53_v2', embeds: { contributors: { data: [] } } }
    const extra = new Map([
      [
        'qup53_v2',
        [
          contributor('hkw4x', 'admin'),
          contributor('ph9rr', 'write'),
          contributor('ph9rr', 'admin', { bibliographic: false }),
          contributor('rd001', 'read'),
          contributor('un001', 'write', { unregistered_contributor: 'A. Person' }),
        ],
      ],
    ])
    expect(permissionRows([{ id: 'qup53', current }], extra)).toEqual([
      { preprintId: 'qup53', personId: 'osf:hkw4x', permission: 'admin' },
      { preprintId: 'qup53', personId: 'osf:ph9rr', permission: 'admin' },
      { preprintId: 'qup53', personId: 'osf:rd001', permission: 'read' },
    ])
  })
})

describe('OSF moderation statistics', () => {
  const action = (id, trigger, at, creator = 'mod01') => ({
    id,
    attributes: { trigger, date_created: at },
    relationships: { creator: { data: { id: creator } } },
  })
  it('counts per week and month, with hours from submit to decision', () => {
    const byVersion = new Map([
      [
        'abc12_v1',
        [
          action('a1', 'submit', '2026-11-28T10:00:00Z', 'auth1'),
          action('a2', 'accept', '2026-12-01T10:00:00Z'),
        ],
      ],
      [
        'def34_v1',
        [
          action('b1', 'submit', '2026-12-01T09:00:00Z', 'auth2'),
          action('b2', 'reject', '2026-12-02T09:00:00Z', 'mod02'),
        ],
      ],
    ])
    const requests = [
      { attributes: { created: '2026-12-02T00:00:00Z', machine_state: 'rejected' } },
    ]
    const { weekly, monthly } = moderationStatsOf(byVersion, requests)
    expect(weekly.map((w) => [w.period, w.submitted, w.accepted, w.rejected])).toEqual([
      ['2026-11-23', 1, 0, 0],
      ['2026-11-30', 1, 1, 1],
    ])
    expect(weekly[1].medianHoursToDecision).toBe(72)
    expect(weekly[1].activeModerators).toBe(2)
    expect(weekly[1].withdrawalRequests).toEqual({ approved: 0, declined: 1, pending: 0 })
    expect(monthly.map((m) => [m.month, m.period, m.submitted])).toEqual([
      ['2026-11', '2026-11', 1],
      ['2026-12', '2026-12', 1],
    ])
  })
})
