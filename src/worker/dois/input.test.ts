// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import {
  depositInput,
  loadBaseRecord,
  loadVersionRecord,
  submissionRecord,
  type VersionRecord,
} from './input'

const record = (over: Partial<VersionRecord> = {}): VersionRecord => ({
  preprintId: 'abc23',
  version: 3,
  fromOsf: false,
  firstPostedAt: null,
  title: '  Fear & loathing in labs ',
  abstract: 'First paragraph,\r\nstill first.\r\n\r\n\r\n  Second.  \n',
  postedAt: '2026-11-19 14:03:00',
  language: 'en',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  publicationDoi: '10.1037/abc0000123',
  authors: [
    {
      name: 'Ada King Lovelace',
      givenName: 'Ada King',
      familyName: 'Lovelace',
      orcid: '0000-0002-1825-0097',
      orcidVerified: true,
      affiliation: ' Analytical Engine Co ',
      affiliationRor: null,
    },
    {
      name: 'Plato',
      givenName: null,
      familyName: 'Plato',
      orcid: 'https://orcid.org/0000-0001-5109-3700',
      orcidVerified: false,
      affiliation: null,
      affiliationRor: null,
    },
    {
      name: 'Bad Orcid',
      givenName: 'Bad',
      familyName: 'Orcid',
      orcid: '1234',
      orcidVerified: true,
      affiliation: '',
      affiliationRor: null,
    },
  ],
  kind: 'version',
  baseDoi: '10.31234/osf.io/abc23',
  previousDoi: '10.31234/osf.io/abc23_v2',
  versionDois: ['10.31234/osf.io/abc23_v1', '10.31234/osf.io/abc23_v2'],
  takedown: null,
  ...over,
})

describe('depositInput', () => {
  const input = depositInput(record(), 'https://next.psyarxiv.org/')

  it("points the DOI at the version's own page", () => {
    expect(input.url).toBe('https://next.psyarxiv.org/preprint/abc23/v3')
  })

  it('carries no DOI: the create names it', () => {
    expect('doi' in input).toBe(false)
  })

  it('numbers the item as OSF did, and sends the version for version_info', () => {
    expect(input.itemNumber).toBe('abc23_v3')
    expect(input.version).toBe('3')
  })

  it('has the title, the posted date and PsyArXiv as the group', () => {
    expect(input.title).toBe('Fear & loathing in labs')
    expect(input.postedDate).toBe('2026-11-19')
    expect(input.groupTitle).toBe('PsyArXiv')
    expect(input.language).toBe('en')
  })

  it('keeps paragraphs, separated by one blank line', () => {
    expect(input.abstract).toBe('First paragraph,\nstill first.\n\nSecond.')
  })

  it('sends names as given and keeps ORCIDs, authenticated only when signed in with', () => {
    expect(input.contributors).toEqual([
      {
        kind: 'person',
        givenName: 'Ada King',
        familyName: 'Lovelace',
        orcid: '0000-0002-1825-0097',
        orcidAuthenticated: true,
        affiliations: ['Analytical Engine Co'],
        role: 'author',
      },
      { kind: 'person', familyName: 'Plato', orcid: '0000-0001-5109-3700', role: 'author' },
      // A malformed ORCID would get the whole deposit refused: dropped, and with it the flag.
      { kind: 'person', givenName: 'Bad', familyName: 'Orcid', role: 'author' },
    ])
  })

  it("sends an affiliation's ROR id with its name", () => {
    const author = (affiliation: string | null, affiliationRor: string | null) => ({
      name: 'Ada Lovelace',
      givenName: 'Ada',
      familyName: 'Lovelace',
      orcid: null,
      orcidVerified: false,
      affiliation,
      affiliationRor,
    })
    const withRor = depositInput(
      record({
        authors: [
          author(' Analytical Engine Co ', 'https://ror.org/04dkp9463'),
          author('Bare Id University', '02mhbdp94'),
          // A malformed id would get the whole deposit refused: the name goes alone.
          author('Typo Institute', 'https://ror.org/nope'),
          // No name to go with it: nothing.
          author(null, 'https://ror.org/04dkp9463'),
        ],
      }),
      'https://x.org',
    )
    expect(withRor.contributors!.map((c) => c.affiliations)).toEqual([
      [{ name: 'Analytical Engine Co', idType: 'ror', id: 'https://ror.org/04dkp9463' }],
      [{ name: 'Bare Id University', idType: 'ror', id: 'https://ror.org/02mhbdp94' }],
      ['Typo Institute'],
      undefined,
    ])
  })

  it('dates the license from the posting', () => {
    expect(input.license).toEqual({
      url: 'https://creativecommons.org/licenses/by/4.0/',
      startDate: '2026-11-19',
    })
  })

  it('is a version of the base and of the version before it, and a preprint of the article', () => {
    expect(input.relations).toEqual([
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23',
      },
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23_v2',
      },
      { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1037/abc0000123' },
    ])
  })

  it('names only the version before while the preprint has no base, and each DOI once', () => {
    const noBase = depositInput(
      record({ baseDoi: null, previousDoi: '10.21428/k7f2m9qxa3', publicationDoi: null }),
      'https://x.org',
    )
    expect(noBase.relations).toEqual([
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: '10.21428/k7f2m9qxa3' },
    ])
    const same = depositInput(
      record({ previousDoi: '10.31234/OSF.IO/abc23', publicationDoi: null }),
      'https://x.org',
    )
    expect(same.relations).toHaveLength(1)
  })

  it('leaves out what is empty or malformed', () => {
    const bare = depositInput(
      record({
        version: 1,
        abstract: ' \n\n ',
        language: 'eng',
        licenseUrl: null,
        publicationDoi: 'not a doi',
        baseDoi: null,
        previousDoi: null,
      }),
      'https://x.org',
    )
    expect(bare).not.toHaveProperty('abstract')
    expect(bare).not.toHaveProperty('language')
    expect(bare).not.toHaveProperty('license')
    expect(bare).not.toHaveProperty('relations')
  })
})

describe('characters XML refuses', () => {
  it('never reach a record: U+FFFE becomes a hyphen, the rest go', () => {
    const input = depositInput(
      record({ title: 'Self\uFFFEesteem\u0001 and mood', abstract: 'A\u000Bb' }),
      'https://x.org',
    )
    expect(input.title).toBe('Self-esteem and mood')
    expect(input.abstract).toBe('Ab')
  })
})

describe('a withdrawn version', () => {
  const withdrawn = (reason: string | null, at: string | null = '2026-11-24 09:30:00') =>
    depositInput(
      record({ takedown: { type: 'withdrawn', at, reason } }),
      'https://next.psyarxiv.org',
    )

  it('keeps its record, titled as it reads off the site, and says why and when', () => {
    const input = withdrawn('The authors found an error in the analysis.')
    expect(input.title).toBe('Withdrawn: Fear & loathing in labs')
    expect(input.status).toEqual({
      type: 'withdrawn',
      date: '2026-11-24',
      description: 'The authors found an error in the analysis.',
    })
    expect(input.version).toBe('3')
    expect(input.contributors).toHaveLength(3)
    expect(input.abstract).toBeDefined()
    expect(input.relations).toHaveLength(3)
  })

  it('never says Withdrawn twice, and always gives Crossref a reason', () => {
    const again = depositInput(
      record({
        title: 'Withdrawn: Fear',
        takedown: { type: 'withdrawn', at: null, reason: ' ' },
      }),
      'https://x.org',
    )
    expect(again.title).toBe('Withdrawn: Fear')
    expect(again.status).toEqual({ type: 'withdrawn', description: 'This preprint was withdrawn.' })
    expect(withdrawn('x'.repeat(2500)).status!.description).toHaveLength(2000)
  })

  it('a version that is up carries no status', () => {
    expect(depositInput(record(), 'https://x.org')).not.toHaveProperty('status')
  })
})

describe('a purged version', () => {
  it('sends only what the purge kept, whatever the record holds', () => {
    const input = depositInput(
      record({
        title: 'Withdrawn preprint',
        takedown: {
          type: 'withdrawn',
          at: '2026-11-25 08:00:00',
          reason: 'Withdrawn for legal reasons',
          purged: true,
        },
      }),
      'https://next.psyarxiv.org',
    )
    expect(input).toEqual({
      url: 'https://next.psyarxiv.org/preprint/abc23/v3',
      title: 'Withdrawn preprint',
      relations: [
        {
          relationshipType: 'isVersionOf',
          identifierType: 'doi',
          identifier: '10.31234/osf.io/abc23',
        },
        {
          relationshipType: 'isVersionOf',
          identifierType: 'doi',
          identifier: '10.31234/osf.io/abc23_v2',
        },
      ],
      postedDate: '2026-11-19',
      groupTitle: 'PsyArXiv',
      itemNumber: 'abc23_v3',
      version: '3',
      status: { type: 'withdrawn', date: '2026-11-25', description: 'Withdrawn for legal reasons' },
    })
  })
})

describe('a base DOI', () => {
  const base = (over: Partial<VersionRecord> = {}) =>
    depositInput(
      record({
        kind: 'base',
        versionDois: [
          '10.31234/osf.io/abc23_v1',
          '10.31234/osf.io/abc23_v2',
          '10.31234/osf.io/abc23_v3',
        ],
        ...over,
      }),
      'https://next.psyarxiv.org/',
    )

  it("resolves to the preprint's page, carries the latest version, and has no version number", () => {
    const input = base()
    expect(input.url).toBe('https://next.psyarxiv.org/preprint/abc23')
    expect(input.itemNumber).toBe('abc23')
    expect(input).not.toHaveProperty('version')
    expect(input.title).toBe('Fear & loathing in labs')
    expect(input.contributors).toHaveLength(3)
  })

  it('is dated by the first posting, a version by its own', () => {
    const first = { firstPostedAt: '2024-05-01 10:00:00' }
    expect(base(first).postedDate).toBe('2024-05-01')
    expect(base(first).license).toEqual({
      url: 'https://creativecommons.org/licenses/by/4.0/',
      startDate: '2024-05-01',
    })
    expect(depositInput(record(first), 'https://x.org').postedDate).toBe('2026-11-19')
    // None stored: the version's.
    expect(base().postedDate).toBe('2026-11-19')
  })

  it('of an OSF-era preprint keeps the item number COS gave it', () => {
    expect(base({ fromOsf: true }).itemNumber).toBe('osf.io/abc23')
    expect(depositInput(record({ fromOsf: true }), 'https://x.org').itemNumber).toBe(
      'osf.io/abc23_v3',
    )
  })

  it('lists every version as hasVersion, and names no base or previous version', () => {
    expect(base().relations).toEqual([
      {
        relationshipType: 'hasVersion',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23_v1',
      },
      {
        relationshipType: 'hasVersion',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23_v2',
      },
      {
        relationshipType: 'hasVersion',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23_v3',
      },
      { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1037/abc0000123' },
    ])
  })

  it('withdrawn or purged, it says so as the versions do', () => {
    const withdrawn = base({ takedown: { type: 'withdrawn', at: null, reason: 'An error' } })
    expect(withdrawn.title).toBe('Withdrawn: Fear & loathing in labs')
    expect(withdrawn.status).toEqual({ type: 'withdrawn', description: 'An error' })
    const purged = base({
      title: 'Withdrawn preprint',
      takedown: { type: 'withdrawn', at: null, reason: null, purged: true },
    })
    expect(purged).toMatchObject({
      url: 'https://next.psyarxiv.org/preprint/abc23',
      title: 'Withdrawn preprint',
      itemNumber: 'abc23',
      status: { type: 'withdrawn' },
    })
    expect(purged).not.toHaveProperty('version')
    expect(purged).not.toHaveProperty('contributors')
    expect(purged.relations).toHaveLength(3)
  })
})

describe('an OSF-era author as Crossref has them', () => {
  const author = {
    name: 'Jeremy K. Miller',
    givenName: 'Jeremy K.',
    familyName: 'Miller',
    orcid: '0000-0003-4409-7660',
    orcidVerified: true,
    affiliation: 'Willamette University',
    affiliationRor: 'https://ror.org/04g9q2h37',
  }

  it('sends the suffix, and every affiliation in order with its ROR id', () => {
    const [c] = depositInput(
      record({
        authors: [
          {
            ...author,
            suffix: 'PhD',
            moreAffiliations: [{ name: 'Center for Open Science' }, { name: ' ', ror: null }],
          },
        ],
      }),
      'https://x.org',
    ).contributors!
    expect(c).toEqual({
      kind: 'person',
      givenName: 'Jeremy K.',
      familyName: 'Miller',
      suffix: 'PhD',
      orcid: '0000-0003-4409-7660',
      orcidAuthenticated: true,
      affiliations: [
        { name: 'Willamette University', idType: 'ror', id: 'https://ror.org/04g9q2h37' },
        'Center for Open Science',
      ],
      role: 'author',
    })
  })

  it('leaves out a suffix Crossref would refuse', () => {
    const [c] = depositInput(
      record({ authors: [{ ...author, suffix: 'Professor Emeritus' }] }),
      'https://x.org',
    ).contributors!
    expect(c).not.toHaveProperty('suffix')
  })
})

describe('contributor names', () => {
  const names = (authors: Partial<VersionRecord['authors'][number]>[]) =>
    depositInput(
      record({
        authors: authors.map((a) => ({
          name: '',
          givenName: null,
          familyName: null,
          orcid: null,
          orcidVerified: false,
          affiliation: null,
          affiliationRor: null,
          ...a,
        })),
      }),
      'https://x.org',
    ).contributors!.map((c) => [c.givenName ?? null, c.familyName])

  it('sends stored names without splitting them', () => {
    expect(
      names([
        { name: 'Anna van der Berg', givenName: 'Anna', familyName: 'van der Berg' },
        { name: 'Wei Wang', givenName: 'Wei', familyName: 'Wang' },
        { name: 'Plato', familyName: 'Plato' },
      ]),
    ).toEqual([
      ['Anna', 'van der Berg'],
      ['Wei', 'Wang'],
      [null, 'Plato'],
    ])
  })

  it('splits a row saved with only a full name, keeping particles and suffixes', () => {
    expect(
      names([{ name: 'Anna van der Berg' }, { name: 'Martin Luther King Jr.' }, { name: 'Plato' }]),
    ).toEqual([
      ['Anna', 'van der Berg'],
      ['Martin Luther', 'King Jr.'],
      [null, 'Plato'],
    ])
  })
})

describe('submissionRecord', () => {
  const ORCID = '0000-0002-1825-0097'
  const setup = () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO users (id, email, name, orcid, orcid_verified)
        VALUES ('u-anna', 'anna@example.org', 'Anna vd Berg', '${ORCID}', 1);
      INSERT INTO submissions (id, submitter_id, state, title, abstract)
        VALUES ('s1', 'u-anna', 'pending', 'A title', 'An abstract.');
      INSERT INTO submission_authors
        (id, submission_id, position, name, given_name, family_name, email, orcid, user_id,
         affiliation, affiliation_ror)
      VALUES
        ('a1', 's1', 0, 'Anna van der Berg', 'Anna', 'van der Berg', 'anna@example.org', '${ORCID}', 'u-anna',
         'University of Amsterdam', 'https://ror.org/04dkp9463'),
        ('a2', 's1', 1, 'Plato', NULL, 'Plato', NULL, NULL, NULL, NULL, NULL),
        ('a3', 's1', 2, 'Old Row van Dijk', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
        ('a4', 's1', 3, 'Second Anna', 'Second', 'Anna', 'other@example.org', '${ORCID}', NULL, NULL, NULL);
    `)
    return d1
  }

  it("reads stored names and ROR ids, splits the old row, and sends only the owner's iD", async () => {
    const r = await submissionRecord(setup(), 's1', null)
    const input = depositInput(r!, 'https://x.org')
    expect(input.contributors).toEqual([
      {
        kind: 'person',
        givenName: 'Anna',
        familyName: 'van der Berg',
        orcid: ORCID,
        orcidAuthenticated: true,
        affiliations: [
          { name: 'University of Amsterdam', idType: 'ror', id: 'https://ror.org/04dkp9463' },
        ],
        role: 'author',
      },
      { kind: 'person', familyName: 'Plato', role: 'author' },
      { kind: 'person', givenName: 'Old Row', familyName: 'van Dijk', role: 'author' },
      // An iD typed on another row is not that row's: it is not sent at all.
      { kind: 'person', givenName: 'Second', familyName: 'Anna', role: 'author' },
    ])
  })
})

describe('an OSF preprint read from the catalog', () => {
  /**
   * Posted on OSF before versions had DOIs of their own (its plain DOI was v1's), then v2 there,
   * and v3 accepted here. The base row and v1's new `_v1` are minted in test mode, and
   * registered unless `status` says otherwise.
   */
  const setup = (status = 'registered') => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO licenses (id, name, url) VALUES ('cc0', 'CC0', 'https://creativecommons.org/publicdomain/zero/1.0/');
      INSERT INTO preprints (id, seq, title, state, current_version, source, license_id, language)
        VALUES ('abcde', 900, 'From OSF, v3', 'published', 3, 'osf', 'cc0', 'nl');
      INSERT INTO people (id, name, given_name, family_name, orcid, orcid_verified, affiliation)
        VALUES ('osf:p1', 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097', 1, 'Engine Co'),
               ('osf:p2', 'Plato', NULL, NULL, NULL, 0, NULL);
      INSERT INTO preprint_authors (preprint_id, person_id, position)
        VALUES ('abcde', 'osf:p1', 0), ('abcde', 'osf:p2', 1);
      INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, doi, posted_at, osf_id)
        VALUES ('osf-1', 'abcde', 1, 'From OSF', 'First.', '10.31234/osf.io/abcde', '2024-05-01 10:00:00', 'abcde_v1'),
               ('osf-2', 'abcde', 2, 'From OSF, v2', 'Second.', '10.31234/osf.io/abcde_v2', '2025-03-01 10:00:00', 'abcde_v2'),
               ('v-3', 'abcde', 3, 'From OSF, v3', 'Third.', NULL, '2026-11-25 10:00:00', NULL);
      INSERT INTO version_dois (version_id, preprint_id, version, kind, doi, mode, status)
        VALUES ('base:abcde', 'abcde', 0, 'base', '10.31234/osf.io/abcde', 'test', '${status}'),
               ('osf-1', 'abcde', 1, 'version', '10.31234/osf.io/abcde_v1', 'test', '${status}'),
               ('v-3', 'abcde', 3, 'version', NULL, NULL, 'pending');
    `)
    return d1
  }

  it("an imported version without a record takes its own title and abstract, and the preprint's authors and license", async () => {
    const r = await loadVersionRecord(setup(), 'osf-1', 'test')
    const input = depositInput(r!, 'https://x.org')
    expect(input).toMatchObject({
      url: 'https://x.org/preprint/abcde/v1',
      title: 'From OSF',
      abstract: 'First.',
      language: 'nl',
      license: { url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
      itemNumber: 'osf.io/abcde_v1',
      version: '1',
    })
    expect(input.contributors).toEqual([
      {
        kind: 'person',
        givenName: 'Ada',
        familyName: 'Lovelace',
        orcid: '0000-0002-1825-0097',
        orcidAuthenticated: true,
        // Not the employer on the OSF profile now: no affiliation given for this paper.
        role: 'author',
      },
      { kind: 'person', familyName: 'Plato', role: 'author' },
    ])
    // Version 1 names the base, its old plain DOI, and nothing before it.
    expect(input.relations).toEqual([
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abcde',
      },
    ])
  })

  it("an imported version with a record of its own reads it: that version's authors, license and language", async () => {
    const d1 = setup()
    await d1.batch([
      d1.prepare(
        `INSERT INTO licenses (id, name, url) VALUES ('cc-by', 'CC BY', 'https://creativecommons.org/licenses/by/4.0/')`,
      ),
      d1.prepare(
        `UPDATE preprint_versions SET license_id = 'cc-by', language = 'en' WHERE id = 'osf-1'`,
      ),
      d1.prepare(
        `INSERT INTO version_authors (version_id, position, person_id, name, given_name,
           family_name, orcid)
         VALUES ('osf-1', 0, 'osf:p1', 'Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1825-0097')`,
      ),
    ])
    const input = depositInput((await loadVersionRecord(d1, 'osf-1', 'test'))!, 'https://x.org')
    expect(input).toMatchObject({
      title: 'From OSF',
      language: 'en',
      license: { url: 'https://creativecommons.org/licenses/by/4.0/' },
    })
    // Plato joined at v3: not an author of v1.
    expect(input.contributors).toEqual([
      {
        kind: 'person',
        givenName: 'Ada',
        familyName: 'Lovelace',
        orcid: '0000-0002-1825-0097',
        orcidAuthenticated: true,
        role: 'author',
      },
    ])
  })

  it('v2 names v1 by its new _v1, never by the plain DOI that is now the base', async () => {
    const r = await loadVersionRecord(setup(), 'osf-2', 'test')
    expect(r).toMatchObject({
      baseDoi: '10.31234/osf.io/abcde',
      previousDoi: '10.31234/osf.io/abcde_v1',
    })
    // While they are on their way, neither is named.
    expect(await loadVersionRecord(setup('pending'), 'osf-2', 'test')).toMatchObject({
      baseDoi: null,
      previousDoi: null,
    })
    // In live mode the test DOIs are not real ones to name: until a live base takes it, the
    // plain DOI is still v1's.
    expect(await loadVersionRecord(setup(), 'osf-2', 'live')).toMatchObject({
      baseDoi: null,
      previousDoi: '10.31234/osf.io/abcde',
    })
  })

  it('the base carries the latest version and lists every version registered so far', async () => {
    const r = await loadBaseRecord(setup(), 'abcde', 'test')
    const input = depositInput(r!, 'https://x.org')
    expect(input).toMatchObject({
      url: 'https://x.org/preprint/abcde',
      title: 'From OSF, v3',
      itemNumber: 'osf.io/abcde',
    })
    expect(input).not.toHaveProperty('version')
    // v3 is not registered yet; it is added once it is (sync.ts).
    expect(input.relations).toEqual([
      {
        relationshipType: 'hasVersion',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abcde_v1',
      },
      {
        relationshipType: 'hasVersion',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abcde_v2',
      },
    ])
  })
})
