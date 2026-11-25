// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../src/test/d1-sqlite'
import { getPreprint } from '../../src/worker/catalog/search'
import { osfHistory } from '../../src/worker/moderation/osf'
import {
  groupWorks,
  peopleRegistry,
  submissionId,
  submissionSql,
  SUBMISSION_AUTHOR_INSERT,
  SUBMISSION_INSERT,
  SUBMISSION_SUBJECT_INSERT,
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
  const subs = []
  const of = (v, kind, preprintId) =>
    versionSubmission(v, {
      kind,
      preprintId,
      submitter: 'osf:ada01',
      actions: actions[v.id],
      authors: registry.authorsOf(v),
      subjects: v.attributes.subjects.flat().map((s) => s.id),
      people: registry.people,
    })
  for (const w of catalog) for (const v of w.versions) subs.push(of(v, 'accepted', w.id))
  for (const h of history) subs.push(of(h.v, 'history', h.workIsPublic ? 'abc12' : null))
  return { registry, catalog, history, subs }
}

describe('each OSF version as a submission', () => {
  it('groups public versions by work and keeps the rest as history', () => {
    const { catalog, history } = build()
    expect(catalog.map((w) => [w.id, w.versions.map((v) => v.id), w.current.id])).toEqual([
      ['abc12', ['abc12_v1', 'abc12_v2'], 'abc12_v2'],
      ['xyz99', ['xyz99_v1'], 'xyz99_v1'],
    ])
    expect(history.map((h) => [h.v.id, h.workIsPublic])).toEqual([['abc12_v3', true]])
  })

  it('an accepted version is accepted, with its own contributors, license, subjects and statements', () => {
    const { subs } = build()
    const [v1, v2] = subs
    expect(v1.submission).toMatchObject({
      id: 'osf-abc12_v1',
      preprintId: 'abc12',
      version: 1,
      state: 'accepted',
      title: 'First',
      // The abstract stays on the version row; not stored a third time.
      abstract: '',
      licenseId: 'lic-by',
      hasCoi: false,
      dataStatus: 'available',
      dataLinks: ['https://data.example/1'],
      tags: ['one'],
      submittedAt: '2024-04-30 09:00:00',
      decidedAt: '2024-05-01 10:00:00',
      decidedBy: 'osf:mod01',
      osfId: 'abc12_v1',
    })
    expect(
      v1.authors.map((a) => [a.name, a.givenName, a.familyName, a.orcid, a.affiliation]),
    ).toEqual([
      ['Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097', null],
      // The name typed on the paper; no parts are known for it.
      ['Bob Typed', null, null, null, null],
    ])
    expect(v1.subjects).toEqual([{ submissionId: 'osf-abc12_v1', subjectId: 'sub-a' }])
    expect(v2.submission).toMatchObject({
      licenseId: 'lic-cc0',
      hasCoi: true,
      coiStatement: 'Funded by B.',
      tags: ['two'],
      // No accept action scraped: the version's posting date.
      decidedAt: '2025-03-01 10:00:00',
      decidedBy: null,
    })
    expect(v2.authors.map((a) => a.personId)).toEqual(['osf:ada01', 'osf:cyy03'])
  })

  it('a withdrawn public version is kept the same way; a rejected one is history, with its abstract', () => {
    const { subs } = build()
    expect(subs.find((s) => s.submission.id === 'osf-xyz99_v1').submission.state).toBe('accepted')
    expect(subs.find((s) => s.submission.id === 'osf-abc12_v3').submission).toMatchObject({
      state: 'rejected',
      abstract: 'Third abstract.',
      decidedBy: 'osf:mod01',
    })
  })

  it("never takes an affiliation from the person's profile", () => {
    const { registry, subs } = build()
    expect(registry.people.get('osf:ada01').affiliation).toBe('Employer Now')
    expect(subs.flatMap((s) => s.authors).every((a) => a.affiliation === null)).toBe(true)
  })
})

describe('the import, loaded', () => {
  /** The fixture's SQL, as build.mjs writes it, into a database with every migration. */
  async function load() {
    const { d1, sqlite } = createTestD1()
    const { subs } = build()
    const rows = subs.map(submissionSql)
    sqlite.exec(`
      INSERT OR REPLACE INTO licenses (id, name, short_name) VALUES ('lic-by', 'CC BY 4.0', 'CC BY 4.0'), ('lic-cc0', 'CC0 1.0', 'CC0 1.0');
      INSERT INTO subjects (id, name, depth, position) VALUES ('sub-a', 'A', 0, 0), ('sub-b', 'B', 0, 1);
      INSERT INTO people (id, name, given_name, family_name, orcid, orcid_verified, affiliation)
        VALUES ('osf:ada01', 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097', 1, 'Employer Now'),
               ('osf:cyy03', 'Cy Young', NULL, NULL, NULL, 0, NULL);
      INSERT INTO preprints (id, seq, title, abstract, state, current_version, license_id, source, osf_submitter_id)
        VALUES ('abc12', 1, 'Second', 'Second abstract.', 'published', 2, 'lic-cc0', 'osf', 'osf:ada01');
      INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('abc12', 'osf:ada01', 0), ('abc12', 'osf:cyy03', 1);
      INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, osf_id, submission_id)
        VALUES ('abc12_v1', 'abc12', 1, 'First', 'First abstract.', 'abc12_v1', '${submissionId('abc12_v1')}'),
               ('abc12_v2', 'abc12', 2, 'Second', NULL, 'abc12_v2', '${submissionId('abc12_v2')}');
      ${SUBMISSION_INSERT} VALUES ${rows.map((r) => r.submission).join(',\n')};
      ${SUBMISSION_AUTHOR_INSERT} VALUES ${rows.flatMap((r) => r.authors).join(',\n')};
      ${SUBMISSION_SUBJECT_INSERT} VALUES ${rows.flatMap((r) => r.subjects).join(',\n')};
    `)
    return d1
  }

  it("each version's page reads its own record", async () => {
    const db = await load()
    const rec = await getPreprint({ DB: db }, 'abc12')
    const v1 = rec.versions.find((v) => v.version === 1).metadata
    expect(v1.authors.map((a) => [a.id, a.name, a.affiliation])).toEqual([
      ['osf:ada01', 'Ada Lovelace', null],
      ['osf:bob02', 'Bob Typed', null],
    ])
    expect(v1.license).toEqual({ id: 'lic-by', name: 'CC BY 4.0' })
    expect(v1.subjects).toEqual([{ id: 'sub-a', name: 'A' }])
    expect(rec.authors.map((a) => a.name)).toEqual(['Ada Lovelace', 'Cy Young'])
  })

  it('accepted OSF versions change no trust signal: only the rejection counts', async () => {
    const db = await load()
    const h = await osfHistory({ DB: db }, 'osf:ada01', 'osf-submitter')
    expect(h).toMatchObject({ rejected: 1, pendingOnOsf: 0 })
    expect(h.recent.filter((r) => r.kind === 'rejected').map((r) => r.id)).toEqual(['osf-abc12_v3'])
  })
})
