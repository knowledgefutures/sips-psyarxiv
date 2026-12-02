import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'

import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { setStorageForTests } from '../storage'
import { startNewVersion } from '../submissions/new-version'
import { buildDump, dumpVersions } from './dumps'
import { getPreprint, publicRecord, recordAtVersion } from './search'

let db: D1Database
let sqlite: DatabaseSync
const env = () => ({ DB: db }) as unknown as WorkerEnv

/**
 * Migration 0034's statements that fill the versions accepted before it from their submissions:
 * the seed's native versions get their metadata that way, as production's did.
 */
const BACKFILL = readFileSync(
  join(import.meta.dirname, '../../db/migrations/0034_version_metadata.sql'),
  'utf8',
)
  .split('--> statement-breakpoint')
  .map((x) => x.replace(/^(\s*--.*\n)*/, '').trim())
  .filter((x) => /^(UPDATE|INSERT)/.test(x))

/**
 * `abcde`, posted here: v1 by Ada alone at Uni A under CC BY, v2 by Ada (now at Uni B) and Bob
 * under CC0, with other keywords, subjects and statements. The preprint row is v2's, as Accept
 * leaves it; each version's own metadata is copied from its submission, as migration 0034 did
 * for versions accepted before Accept wrote it. `osf01`, from OSF: v1 imported before versions
 * kept their own, v2 with its own (and its abstract still only on the preprint).
 */
function seed() {
  sqlite.exec(`
    INSERT OR REPLACE INTO licenses (id, name, short_name) VALUES ('cc-by', 'CC BY 4.0', 'CC BY 4.0'), ('cc0', 'CC0 1.0', 'CC0 1.0');
    INSERT INTO subjects (id, name, depth, position) VALUES ('s-cog', 'Cognition', 0, 0), ('s-soc', 'Social', 0, 1);
    INSERT INTO users (id, email, name, orcid, orcid_verified, affiliation)
      VALUES ('u-ada', 'ada@example.org', 'Ada', '0000-0002-1825-0097', 1, 'Uni C (account)');
    INSERT INTO people (id, name, given_name, family_name, orcid, orcid_verified, user_id, affiliation)
      VALUES ('p-ada', 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097', 1, 'u-ada', NULL),
             ('p-bob', 'Bob Byron', 'Bob', 'Byron', NULL, 0, NULL, NULL),
             ('osf:old', 'Olga Old', 'Olga', 'Old', NULL, 0, NULL, 'Employer Now');

    INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at,
        version_posted_at, license_id, publication_doi, has_coi, coi_statement, data_status,
        data_links, tags, language, author_count, first_author, source, submitter_id)
      VALUES ('abcde', 1, 'Second title', 'Second abstract.', 'published', 2, '2026-01-01 10:00:00',
        '2026-06-01 10:00:00', 'cc0', '10.1234/journal', 1, 'Funded by B.', 'available',
        '["https://data.example/2"]', '["two"]', 'nl', 2, 'Ada Lovelace', 'native', 'u-ada');
    INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('abcde', 'p-ada', 0), ('abcde', 'p-bob', 1);
    INSERT INTO preprint_subjects (preprint_id, subject_id) VALUES ('abcde', 's-soc');
    INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, posted_at, submission_id, file_hash, file_name)
      VALUES ('v-1', 'abcde', 1, 'First title', 'First abstract.', '2026-01-01 10:00:00', 'sub-1', 'h1', 'one.pdf'),
             ('v-2', 'abcde', 2, 'Second title', 'Second abstract.', '2026-06-01 10:00:00', 'sub-2', 'h2', 'two.pdf');

    INSERT INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract,
        license_id, has_coi, coi_statement, data_status, data_links, prereg_status, tags, language)
      VALUES ('sub-1', 'abcde', 1, 'u-ada', 'accepted', 'First title', 'First abstract.', 'cc-by',
        0, NULL, 'no', '[]', 'available', '["one"]', 'en'),
             ('sub-2', 'abcde', 2, 'u-ada', 'accepted', 'Second title', 'Second abstract.', 'cc0',
        1, 'Funded by B.', 'available', '["https://data.example/2"]', NULL, '["two"]', 'nl');
    INSERT INTO submission_authors (id, submission_id, position, name, given_name, family_name,
        email, orcid, affiliation, affiliation_ror, user_id, person_id)
      VALUES ('a-1', 'sub-1', 0, 'Ada Lovelace', 'Ada', 'Lovelace', 'ada@example.org',
        '0000-0002-1825-0097', 'Uni A', 'https://ror.org/00aaaaa00', 'u-ada', 'p-ada'),
             ('a-2', 'sub-2', 0, 'Ada Lovelace', 'Ada', 'Lovelace', 'ada@example.org',
        '0000-0002-1825-0097', 'Uni B', 'https://ror.org/00bbbbb00', 'u-ada', 'p-ada'),
             ('a-3', 'sub-2', 1, 'Bob Byron', 'Bob', 'Byron', 'bob@example.org', NULL,
        'Institute D', NULL, NULL, 'p-bob');
    INSERT INTO submission_subjects (submission_id, subject_id) VALUES ('sub-1', 's-cog'), ('sub-2', 's-soc');

    INSERT INTO preprints (id, seq, title, abstract, state, current_version, license_id, tags,
        author_count, source, submitter_id)
      VALUES ('osf01', 2, 'OSF v2', 'OSF abstract v2.', 'published', 2, 'cc0', '["osf-now"]', 1,
        'osf', 'u-ada');
    INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES ('osf01', 'osf:old', 0);
    INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, osf_id, license_id, tags)
      VALUES ('osf01_v1', 'osf01', 1, 'OSF v1', 'OSF abstract v1.', 'osf01_v1', NULL, '[]'),
             ('osf01_v2', 'osf01', 2, 'OSF v2', NULL, 'osf01_v2', 'cc0', '["osf-now"]');
    INSERT INTO version_authors (version_id, position, person_id, name, given_name, family_name)
      VALUES ('osf01_v2', 0, 'osf:old', 'Olga Old', 'Olga', 'Old');
  `)
  for (const stmt of BACKFILL) sqlite.exec(stmt)
}

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  seed()
})

describe('a version reads its own metadata', () => {
  it('versions accepted before Accept copied it get theirs from their submissions (0034)', () => {
    expect(
      sqlite
        .prepare(
          `SELECT v.id, v.license_id, v.tags, v.language, v.prereg_status,
             (SELECT json_group_array(a.affiliation) FROM version_authors a WHERE a.version_id = v.id) AS affiliations,
             (SELECT json_group_array(subject_id) FROM version_subjects s WHERE s.version_id = v.id) AS subjects
           FROM preprint_versions v WHERE v.preprint_id = 'abcde' ORDER BY v.version`,
        )
        .all(),
    ).toEqual([
      {
        id: 'v-1',
        license_id: 'cc-by',
        tags: '["one"]',
        language: 'en',
        prereg_status: 'available',
        affiliations: '["Uni A"]',
        subjects: '["s-cog"]',
      },
      {
        id: 'v-2',
        license_id: 'cc0',
        tags: '["two"]',
        language: 'nl',
        prereg_status: null,
        affiliations: '["Uni B","Institute D"]',
        subjects: '["s-soc"]',
      },
    ])
  })

  it('a later edit of the submission changes nothing public', async () => {
    sqlite.exec(`
      UPDATE submissions SET license_id = 'cc0', tags = '["edited"]' WHERE id = 'sub-1';
      UPDATE submission_authors SET affiliation = 'Edited' WHERE id = 'a-1';
    `)
    const v1 = recordAtVersion((await getPreprint(env(), 'abcde'))!, 1)!
    expect(v1.license?.id).toBe('cc-by')
    expect(v1.tags).toEqual(['one'])
    expect(v1.authors[0]!.affiliation).toBe('Uni A')
  })

  it('the record is the latest version: its authors and affiliations as given for it', async () => {
    const rec = (await getPreprint(env(), 'abcde'))!
    expect(rec.version).toBe(2)
    expect(rec.authors.map((a) => [a.id, a.name, a.affiliation, a.affiliationRor])).toEqual([
      ['p-ada', 'Ada Lovelace', 'Uni B', 'https://ror.org/00bbbbb00'],
      ['p-bob', 'Bob Byron', 'Institute D', null],
    ])
    expect(rec.authors[0]!.orcidVerified).toBe(true)
    expect(rec.license).toEqual({ id: 'cc0', name: 'CC0 1.0' })
  })

  it('an older version shows its own authors, license, subjects, keywords and statements', async () => {
    const rec = (await getPreprint(env(), 'abcde'))!
    const v1 = recordAtVersion(rec, 1)!
    expect(v1).toMatchObject({
      version: 1,
      title: 'First title',
      abstract: 'First abstract.',
      url: '/preprint/abcde/v1',
      license: { id: 'cc-by', name: 'CC BY 4.0' },
      subjects: [{ id: 's-cog', name: 'Cognition' }],
      tags: ['one'],
      language: 'en',
      hasCoi: false,
      dataStatus: 'no',
      hasData: false,
      hasPrereg: true,
      authorCount: 1,
      // The work's, on every version.
      firstPostedAt: '2026-01-01 10:00:00',
      publicationDoi: '10.1234/journal',
    })
    expect(v1.authors.map((a) => [a.name, a.affiliation])).toEqual([['Ada Lovelace', 'Uni A']])
    expect(recordAtVersion(rec, 2)).toBe(rec)
    expect(recordAtVersion(rec, 3)).toBeNull()
  })

  it('an imported version without a record of its own shows the preprint, as before', async () => {
    const rec = (await getPreprint(env(), 'osf01'))!
    const [v2, v1] = rec.versions
    expect(v1!.metadata).toBeNull()
    expect(v2!.metadata?.authors.map((a) => [a.id, a.affiliation])).toEqual([['osf:old', null]])
    // The import keeps the current version's abstract on the preprint only.
    expect(v2!.abstract).toBe('OSF abstract v2.')
    const old = recordAtVersion(rec, 1)!
    expect(old).toMatchObject({ title: 'OSF v1', abstract: 'OSF abstract v1.', tags: ['osf-now'] })
    expect(old.authors.map((a) => a.name)).toEqual(['Olga Old'])
  })

  it('a purged preprint keeps no version metadata', async () => {
    sqlite.exec(
      `UPDATE preprints SET state = 'withdrawn', removed_at = '2026-11-01', purged_at = '2026-11-02'
       WHERE id = 'abcde'`,
    )
    const rec = publicRecord((await getPreprint(env(), 'abcde'))!)
    expect(rec.authors).toEqual([])
    expect(rec.versions.map((v) => [v.metadata, v.abstract])).toEqual([
      [null, null],
      [null, null],
    ])
    expect(recordAtVersion(rec, 1)!.authors).toEqual([])
  })

  it('bulk files carry each version with its own metadata', async () => {
    const out = await dumpVersions(env(), ['abcde', 'osf01'], 'https://x.org')
    expect(out.get('abcde')!.map((v) => [v.version, v.url, v.metadata?.license?.id])).toEqual([
      [1, 'https://x.org/preprint/abcde/v1', 'cc-by'],
      [2, 'https://x.org/preprint/abcde/v2', 'cc0'],
    ])
    expect(out.get('osf01')!.map((v) => [v.version, v.abstract, !!v.metadata])).toEqual([
      [1, 'OSF abstract v1.', false],
      [2, 'OSF abstract v2.', true],
    ])
  })

  it("a year's bulk file is gzipped JSON Lines, one preprint a line, with its versions", async () => {
    const store = memoryStorage()
    setStorageForTests(store)
    try {
      const built = await buildDump(env(), 2026, 'https://x.org')
      expect(built).toMatchObject({ name: 'psyarxiv-2026.jsonl.gz', year: 2026, records: 1 })
      const gz = await (await store.get('dumps/psyarxiv-2026.jsonl.gz'))!.arrayBuffer()
      expect(built.size).toBe(gz.byteLength)
      const text = gunzipSync(new Uint8Array(gz)).toString('utf8')
      expect(text.endsWith('\n')).toBe(true)
      const lines = text
        .trimEnd()
        .split('\n')
        .map((l) => JSON.parse(l))
      expect(lines.map((l) => [l.id, l.url, l.versions.length])).toEqual([
        ['abcde', 'https://x.org/preprint/abcde', 2],
      ])
      expect(lines[0].versions[0].metadata.authors[0].affiliation).toBe('Uni A')
      const manifest = JSON.parse(await (await store.get('dumps/manifest.json'))!.text())
      expect(manifest['psyarxiv-2026.jsonl.gz'].records).toBe(1)
    } finally {
      setStorageForTests(undefined)
    }
  })
})

describe('a new version starts from the version before it', () => {
  const ada = {
    id: 'u-ada',
    email: 'ada@example.org',
    orcid: '0000-0002-1825-0097',
    affiliation: 'Uni C (account)',
  }
  const authorsOf = (id: string) =>
    sqlite
      .prepare(
        `SELECT position, name, given_name, family_name, email, orcid, affiliation, affiliation_ror,
           user_id, person_id FROM submission_authors WHERE submission_id = ? ORDER BY position`,
      )
      .all(id)

  it("copies every author as entered: co-authors' affiliations, ROR ids and emails too", async () => {
    expect(await startNewVersion(db, 'abcde', ada, 'new')).toEqual({ from: 'sub-2' })
    expect(authorsOf('new')).toEqual([
      {
        position: 0,
        name: 'Ada Lovelace',
        given_name: 'Ada',
        family_name: 'Lovelace',
        email: 'ada@example.org',
        orcid: '0000-0002-1825-0097',
        affiliation: 'Uni B',
        affiliation_ror: 'https://ror.org/00bbbbb00',
        user_id: 'u-ada',
        person_id: 'p-ada',
      },
      {
        position: 1,
        name: 'Bob Byron',
        given_name: 'Bob',
        family_name: 'Byron',
        email: 'bob@example.org',
        orcid: null,
        affiliation: 'Institute D',
        affiliation_ror: null,
        user_id: null,
        person_id: 'p-bob',
      },
    ])
  })

  it("copies the version's metadata and subjects, and the work's journal article", async () => {
    await startNewVersion(db, 'abcde', ada, 'new')
    expect(
      sqlite
        .prepare(
          `SELECT preprint_id, submitter_id, state, title, abstract, license_id, has_coi,
             coi_statement, data_status, data_links, tags, language, publication_doi
           FROM submissions WHERE id = 'new'`,
        )
        .get(),
    ).toEqual({
      preprint_id: 'abcde',
      submitter_id: 'u-ada',
      state: 'draft',
      title: 'Second title',
      abstract: 'Second abstract.',
      license_id: 'cc0',
      has_coi: 1,
      coi_statement: 'Funded by B.',
      data_status: 'available',
      data_links: '["https://data.example/2"]',
      tags: '["two"]',
      language: 'nl',
      publication_doi: '10.1234/journal',
    })
    expect(
      sqlite
        .prepare("SELECT subject_id FROM submission_subjects WHERE submission_id = 'new'")
        .all(),
    ).toEqual([{ subject_id: 's-soc' }])
  })

  it("from an imported version's record, the claimed author is the submitter, with their email", async () => {
    sqlite.exec(`UPDATE people SET user_id = 'u-ada' WHERE id = 'osf:old'`)
    expect(await startNewVersion(db, 'osf01', ada, 'next')).toEqual({ from: null })
    expect(authorsOf('next')).toEqual([
      expect.objectContaining({
        name: 'Olga Old',
        email: 'ada@example.org',
        // None given for the paper: the account's, as for a first submission.
        affiliation: 'Uni C (account)',
        user_id: 'u-ada',
        person_id: 'osf:old',
      }),
    ])
  })

  it('from an imported version without a record, the preprint row, as before', async () => {
    sqlite.exec(`
      DELETE FROM version_authors WHERE version_id = 'osf01_v2';
      UPDATE people SET user_id = 'u-ada' WHERE id = 'osf:old';
    `)
    expect(await startNewVersion(db, 'osf01', ada, 'next')).toEqual({ from: null })
    expect(authorsOf('next')).toEqual([
      expect.objectContaining({
        name: 'Olga Old',
        email: 'ada@example.org',
        affiliation: 'Uni C (account)',
        person_id: 'osf:old',
      }),
    ])
    expect(
      sqlite.prepare("SELECT title, abstract, tags FROM submissions WHERE id = 'next'").get(),
    ).toEqual({ title: 'OSF v2', abstract: 'OSF abstract v2.', tags: '["osf-now"]' })
  })
})
