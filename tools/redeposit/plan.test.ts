// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '~/test/d1-sqlite'

import {
  isStripped,
  mergeOrcids,
  xmlSafe,
  plan,
  roleOf,
  type DoilyRecord,
  type HoldReason,
  type Json,
  type PlanItem,
} from './plan'

const P = '10.31234'
const APP = 'https://www.psyarxiv.org'

let db: D1Database
let sqlite: DatabaseSync
let deposits: DoilyRecord[]
const holds = new Map<string, HoldReason>()

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  deposits = []
  holds.clear()
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO licenses (id, name, url) VALUES ('cc-by', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')`,
    )
    .run()
  sqlite
    .prepare(
      `INSERT INTO people (id, name, given_name, family_name, orcid, orcid_verified)
       VALUES ('osf:p1', 'Grace Hopper PhD', 'Grace', 'Hopper PhD', '0000-0002-1825-0097', 1),
              ('osf:p2', 'Alan Turing', 'Alan', 'Turing', '0000-0001-5109-3700', 0)`,
    )
    .run()
})

function preprint(
  id: string,
  o: { state?: string; versions?: number[]; publicationDoi?: string } = {},
) {
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, abstract, state, current_version, source, license_id, publication_doi)
       VALUES (?, ?, ?, 'Current abstract.', ?, ?, 'osf', 'cc-by', ?)`,
    )
    .run(
      id,
      Math.floor(Math.random() * 1e9),
      `Preprint ${id}`,
      o.state ?? 'published',
      Math.max(...(o.versions ?? [1])),
      o.publicationDoi ?? null,
    )
  for (const n of o.versions ?? [1]) version(id, n)
}

function version(id: string, n: number, o: { state?: string; doi?: string | null } = {}) {
  sqlite
    .prepare(
      `INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, doi, posted_at, state, license_id, language)
       VALUES (?, ?, ?, ?, ?, ?, '2024-03-01 10:00:00', ?, 'cc-by', 'en')`,
    )
    .run(
      `${id}_v${n}`,
      id,
      n,
      `Clean title of ${id} v${n}`,
      `First paragraph of v${n}.\n\nSecond paragraph.`,
      o.doi === undefined ? `${P}/osf.io/${id}_v${n}` : o.doi,
      o.state ?? 'published',
    )
  sqlite
    .prepare(
      `INSERT INTO version_authors (version_id, position, person_id, name, given_name, family_name, orcid)
       VALUES (?, 0, 'osf:p1', 'Grace Hopper PhD', 'Grace', 'Hopper PhD', '0000-0002-1825-0097'),
              (?, 1, 'osf:p2', 'Alan Turing', 'Alan', 'Turing', '0000-0001-5109-3700')`,
    )
    .run(`${id}_v${n}`, `${id}_v${n}`)
}

/** A deposit as the import left it: COS's record, pointing at OSF. */
function deposit(doi: string, url: string, input: Json = {}, o: { registered?: boolean } = {}) {
  const d: DoilyRecord = {
    depositId: `dep_${deposits.length}`,
    doi,
    url,
    registered: o.registered ?? true,
    unmapped: [],
    input: {
      doi,
      url,
      title: 'Messy &amp; title',
      abstract: 'Gluedtogether abstract',
      contributors: [
        {
          kind: 'person',
          givenName: 'Grace',
          familyName: 'Hopper',
          affiliations: [{ name: 'Yale', idType: 'ror', id: 'https://ror.org/03v76x132' }],
          role: 'author',
        },
        {
          kind: 'person',
          givenName: 'Alan',
          familyName: 'Turing',
          orcid: 'https://orcid.org/0000-0001-5109-3700',
          orcidAuthenticated: true,
          role: 'author',
        },
      ],
      postedDate: '2024-02-28',
      groupTitle: 'PsyArXiv',
      funding: [{ funderName: 'NSF' }],
      ...input,
    },
  }
  deposits.push(d)
  return d
}

const run = () => plan({ db, deposits, holds, appUrl: APP, prefix: P })
const item = (items: PlanItem[], doi: string) => items.find((i) => i.doi === doi)!

describe('roleOf', () => {
  it('reads the role from OSF and PsyArXiv addresses of the same preprint', () => {
    expect(roleOf('https://osf.io/abcde', 'abcde')).toEqual({ kind: 'base' })
    expect(roleOf('https://osf.io/abcde_v3', 'abcde')).toEqual({ kind: 'version', version: 3 })
    expect(roleOf('https://www.psyarxiv.org/preprint/abcde/v2', 'abcde')).toEqual({
      kind: 'version',
      version: 2,
    })
    expect(roleOf('https://www.psyarxiv.org/preprint/abcde', 'abcde')).toEqual({ kind: 'base' })
    expect(roleOf('https://osf.io/fghij_v1', 'abcde')).toBeNull()
    expect(roleOf('https://osf.io/preprints/psyarxiv/abcde', 'abcde')).toBeNull()
  })
})

describe('a version DOI', () => {
  it("keeps Crossref's record and takes the URL, version, title, abstract and verified ORCIDs", async () => {
    preprint('abcde', { versions: [1, 2] })
    deposit(`${P}/osf.io/abcde`, 'https://osf.io/abcde')
    deposit(`${P}/osf.io/abcde_v1`, 'https://osf.io/abcde_v1')
    const d = deposit(`${P}/osf.io/abcde_v2`, 'https://osf.io/abcde_v2')
    const { items } = await run()
    const i = item(items, d.doi)
    expect(i.outcome).toBe('send')
    expect(i.role).toBe('v2')
    const sent = i.input!
    expect(sent.url).toBe(`${APP}/preprint/abcde/v2`)
    expect(sent.version).toBe('2')
    expect(sent.itemNumber).toBe('osf.io/abcde_v2')
    expect(sent.title).toBe('Clean title of abcde v2')
    expect(sent.abstract).toBe('First paragraph of v2.\n\nSecond paragraph.')
    // Crossref's: names, affiliations with ROR, posted date, funding.
    expect(sent.postedDate).toBe('2024-02-28')
    expect(sent.funding).toEqual([{ funderName: 'NSF' }])
    const [grace, alan] = sent.contributors as Json[]
    expect(grace).toMatchObject({
      familyName: 'Hopper',
      affiliations: [{ name: 'Yale', idType: 'ror', id: 'https://ror.org/03v76x132' }],
      orcid: 'https://orcid.org/0000-0002-1825-0097',
      orcidAuthenticated: true,
    })
    expect(alan!.orcid).toBe('https://orcid.org/0000-0001-5109-3700')
    // Crossref had no license: PsyArXiv's, from the posted date Crossref has.
    expect(sent.license).toEqual({
      url: 'https://creativecommons.org/licenses/by/4.0/',
      startDate: '2024-02-28',
    })
    expect(sent.relations).toEqual([
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: `${P}/osf.io/abcde` },
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: `${P}/osf.io/abcde_v1`,
      },
    ])
    expect(i.changes).toEqual(
      expect.arrayContaining([
        'url',
        'version',
        'title',
        'abstract',
        'license',
        'links_added',
        'orcid',
      ]),
    )
    expect(i.flags).toEqual([])
  })

  it("flags an author list of another length, and keeps Crossref's", async () => {
    preprint('abcde')
    const d = deposit(`${P}/osf.io/abcde_v1`, 'https://osf.io/abcde_v1', {
      contributors: [{ kind: 'person', givenName: 'Grace', familyName: 'Hopper', role: 'author' }],
    })
    const i = item((await run()).items, d.doi)
    expect(i.flags).toContain('author_count_differs')
    expect((i.input!.contributors as Json[]).length).toBe(1)
  })

  it('leaves out a license Crossref has and an abstract PsyArXiv lacks', async () => {
    preprint('abcde')
    sqlite.prepare(`UPDATE preprint_versions SET abstract = NULL`).run()
    sqlite.prepare(`UPDATE preprints SET abstract = NULL`).run()
    const d = deposit(`${P}/osf.io/abcde_v1`, 'https://osf.io/abcde_v1', {
      license: { url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
    })
    const i = item((await run()).items, d.doi)
    expect(i.input!.license).toEqual({ url: 'https://creativecommons.org/licenses/by-nc/4.0/' })
    expect(i.input!.abstract).toBe('Gluedtogether abstract')
    expect(i.flags).toContain('abstract_kept')
  })

  it('links only to DOIs Crossref has, and drops version links to ones it does not', async () => {
    preprint('abcde', { versions: [1, 2] })
    deposit(`${P}/osf.io/abcde_v1`, 'https://osf.io/abcde_v1', {}, { registered: false })
    const d = deposit(`${P}/osf.io/abcde_v2`, 'https://osf.io/abcde_v2', {
      relations: [
        {
          relationshipType: 'isVersionOf',
          identifierType: 'doi',
          identifier: `${P}/osf.io/abcde_v1`,
        },
        {
          relationshipType: 'isSupplementedBy',
          identifierType: 'doi',
          identifier: '10.17605/osf.io/xyz',
        },
      ],
    })
    const i = item((await run()).items, d.doi)
    expect(i.input!.relations).toEqual([
      {
        relationshipType: 'isSupplementedBy',
        identifierType: 'doi',
        identifier: '10.17605/osf.io/xyz',
      },
    ])
    expect(i.changes).toContain('links_dropped')
  })
})

describe('a plain DOI', () => {
  it('as version 1 goes to /v1 and is numbered 1; a later version links back to it', async () => {
    preprint('abcde', { versions: [1, 2] })
    const v1 = deposit(`${P}/osf.io/abcde`, 'https://osf.io/abcde_v1')
    const v2 = deposit(`${P}/osf.io/abcde_v2`, 'https://osf.io/abcde_v2')
    const { items } = await run()
    expect(item(items, v1.doi).input).toMatchObject({
      url: `${APP}/preprint/abcde/v1`,
      version: '1',
    })
    expect(item(items, v2.doi).input!.relations).toEqual([
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: v1.doi },
    ])
  })

  it('as a base goes to the preprint, carries no version and lists the versions', async () => {
    preprint('abcde', { versions: [1, 2] })
    const b = deposit(`${P}/osf.io/abcde`, 'https://osf.io/abcde', { version: '2' })
    deposit(`${P}/osf.io/abcde_v1`, 'https://osf.io/abcde_v1')
    deposit(`${P}/osf.io/abcde_v2`, 'https://osf.io/abcde_v2')
    const i = item((await run()).items, b.doi)
    expect(i.role).toBe('base')
    expect(i.input!.url).toBe(`${APP}/preprint/abcde`)
    expect(i.input!).not.toHaveProperty('version')
    expect(i.input!.itemNumber).toBe('osf.io/abcde')
    expect(i.input!.title).toBe('Clean title of abcde v2')
    expect(i.input!.relations).toEqual([
      { relationshipType: 'hasVersion', identifierType: 'doi', identifier: `${P}/osf.io/abcde_v1` },
      { relationshipType: 'hasVersion', identifierType: 'doi', identifier: `${P}/osf.io/abcde_v2` },
    ])
  })
})

describe('held and skipped', () => {
  it('holds withdrawn versions, preprints with no page, and the lists from outside', async () => {
    preprint('wwwww', { versions: [1, 2] })
    sqlite.prepare(`UPDATE preprint_versions SET state = 'withdrawn' WHERE id = 'wwwww_v2'`).run()
    preprint('ddddd', { state: 'withdrawn' })
    preprint('mmmmm')
    holds.set(`${P}/osf.io/mmmmm_v1`, 'crossref_move')
    deposit(`${P}/osf.io/wwwww_v1`, 'https://osf.io/wwwww_v1')
    deposit(`${P}/osf.io/wwwww_v2`, 'https://osf.io/wwwww_v2')
    deposit(`${P}/osf.io/ddddd_v1`, 'https://osf.io/ddddd_v1')
    deposit(`${P}/osf.io/gone1_v1`, 'https://osf.io/gone1_v1')
    deposit(`${P}/osf.io/mmmmm_v1`, 'https://osf.io/mmmmm_v1')
    deposit(`${P}/osf.io/xxxxx_v2`, 'https://osf.io/xxxxx_v1')
    deposit(`${P}/abcde_v1`, 'https://www.psyarxiv.org/preprint/abcde/v1')
    const { items } = await run()
    const why = (doi: string) => {
      const i = item(items, `${P}/${doi}`)
      return [i.outcome, i.reason]
    }
    expect(why('osf.io/wwwww_v1')).toEqual(['send', undefined])
    expect(why('osf.io/wwwww_v2')).toEqual(['hold', 'withdrawn'])
    expect(why('osf.io/ddddd_v1')).toEqual(['hold', 'withdrawn'])
    expect(why('osf.io/gone1_v1')).toEqual(['hold', 'no_page'])
    expect(why('osf.io/mmmmm_v1')).toEqual(['hold', 'crossref_move'])
    expect(why('osf.io/xxxxx_v2')).toEqual(['hold', 'url_mismatch'])
    expect(why('abcde_v1')).toEqual(['skip', 'not_osf_era'])
  })

  it("skips a DOI PsyArXiv's own sweep has a row for", async () => {
    preprint('abcde', { versions: [1, 2] })
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version, kind, doi, status)
         VALUES ('base:abcde', 'abcde', 0, 'base', ?, 'registered')`,
      )
      .run(`${P}/osf.io/abcde`)
    const d = deposit(`${P}/osf.io/abcde`, 'https://www.psyarxiv.org/preprint/abcde')
    expect(item((await run()).items, d.doi)).toMatchObject({
      outcome: 'skip',
      reason: 'psyarxiv_sends_it',
    })
  })
})

describe('a record stripped by mistake', () => {
  it("keeps Crossref's posted date and COS's version links that still hold", async () => {
    preprint('ppppp', { versions: [1, 2, 3] })
    deposit(`${P}/osf.io/ppppp_v1`, 'https://osf.io/ppppp_v1')
    const d = deposit(`${P}/osf.io/ppppp_v3`, 'https://osf.io/ppppp_v3', {
      title: 'WITHDRAWN',
      contributors: [],
      postedDate: '2023-05-06',
      relations: [
        {
          relationshipType: 'isVersionOf',
          identifierType: 'doi',
          identifier: `${P}/osf.io/ppppp_v1`,
        },
      ],
    })
    const i = item((await run()).items, d.doi)
    expect(i.changes).toEqual(['full_record'])
    expect(i.input!.postedDate).toBe('2023-05-06')
    expect(i.input!.license).toMatchObject({ startDate: '2023-05-06' })
    expect(i.input!.relations).toContainEqual({
      relationshipType: 'isVersionOf',
      identifierType: 'doi',
      identifier: `${P}/osf.io/ppppp_v1`,
    })
  })

  it("gets PsyArXiv's full record, authors included", async () => {
    preprint('sssss')
    const d = deposit(`${P}/osf.io/sssss_v1`, 'https://osf.io/sssss_v1', {
      title: 'REMOVED DUE TO POLICY VIOLATIONS',
      contributors: [],
      abstract: undefined,
    })
    expect(isStripped(d.input)).toBe(true)
    const i = item((await run()).items, d.doi)
    expect(i.changes).toEqual(['full_record'])
    expect(i.input).toMatchObject({
      doi: d.doi,
      url: `${APP}/preprint/sssss/v1`,
      title: 'Clean title of sssss v1',
      version: '1',
      itemNumber: 'osf.io/sssss_v1',
    })
    expect((i.input!.contributors as Json[]).map((c) => c.familyName)).toEqual([
      'Hopper PhD',
      'Turing',
    ])
  })
})

describe('the journal article', () => {
  it("is added when Crossref has none, and Crossref's kept when they differ", async () => {
    preprint('jjjjj', { publicationDoi: 'https://doi.org/10.1037/ABC123' })
    preprint('kkkkk', { publicationDoi: '10.1037/abc123' })
    const j = deposit(`${P}/osf.io/jjjjj_v1`, 'https://osf.io/jjjjj_v1')
    const k = deposit(`${P}/osf.io/kkkkk_v1`, 'https://osf.io/kkkkk_v1', {
      relations: [
        { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1000/other' },
      ],
    })
    const { items } = await run()
    expect(item(items, j.doi).input!.relations).toEqual([
      { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1037/abc123' },
    ])
    expect(item(items, k.doi).input!.relations).toEqual([
      { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1000/other' },
    ])
    expect(item(items, k.doi).flags).toContain('journal_conflict')
  })

  it("is left out when Crossref's record already links to a DOI doi.org doesn't know", async () => {
    preprint('qqqqq')
    const d = deposit(`${P}/osf.io/qqqqq_v1`, 'https://osf.io/qqqqq_v1', {
      relations: [
        {
          relationshipType: 'isPreprintOf',
          identifierType: 'doi',
          identifier: '10.1/x?scroll=top',
        },
      ],
    })
    const { items } = await plan({
      db,
      deposits,
      holds,
      appUrl: APP,
      prefix: P,
      missing: new Set(['10.1/x?scroll=top']),
    })
    const i = item(items, d.doi)
    expect(i.flags).toEqual(['journal_missing'])
    expect(JSON.stringify(i.input!.relations ?? [])).not.toContain('scroll')
  })

  it("is never the preprint's own DOI", async () => {
    preprint('sssss', { publicationDoi: `${P}/osf.io/sssss` })
    const d = deposit(`${P}/osf.io/sssss`, 'https://osf.io/sssss')
    const i = item((await run()).items, d.doi)
    expect(JSON.stringify(i.input!.relations ?? [])).not.toContain('isPreprintOf')
  })

  it("is left out and flagged when doi.org doesn't know it, in a patch and a new record", async () => {
    preprint('mmmmm', { publicationDoi: '10.7777/77777', versions: [1, 2] })
    const m = deposit(`${P}/osf.io/mmmmm_v1`, 'https://osf.io/mmmmm_v1')
    const { items } = await plan({
      db,
      deposits,
      holds,
      appUrl: APP,
      prefix: P,
      missing: new Set(['10.7777/77777']),
    })
    const patched = item(items, m.doi)
    expect(patched.flags).toContain('journal_missing')
    expect(JSON.stringify(patched.input)).not.toContain('10.7777/77777')
    const fresh = item(items, `${P}/osf.io/mmmmm_v2`)
    expect(fresh.changes).toEqual(['new_doi'])
    expect(fresh.flags).toEqual(['journal_missing'])
    expect(JSON.stringify(fresh.input)).not.toContain('10.7777/77777')
  })
})

describe('mergeOrcids', () => {
  const author = (name: string, given: string, family: string, orcid: string) => ({
    name,
    givenName: given,
    familyName: family,
    orcid,
    orcidVerified: true,
    affiliation: null,
    affiliationRor: null,
  })

  it("keeps Crossref's ORCID when they differ, and leaves out one that matches nobody", () => {
    const r = mergeOrcids(
      [
        {
          kind: 'person',
          givenName: 'Ada',
          familyName: 'Lovelace',
          orcid: '0000-0002-0000-0001',
          role: 'author',
        },
        { kind: 'person', givenName: 'Kurt', familyName: 'Gödel', role: 'author' },
      ],
      [
        author('Ada Lovelace', 'Ada', 'Lovelace', '0000-0002-1694-233X'),
        author('Someone Else', 'Someone', 'Else', '0000-0003-1415-9269'),
        author('Kurt Godel', 'Kurt', 'Godel', '0000-0001-2345-6789'),
      ],
    )
    expect(r.flags.sort()).toEqual(['orcid_conflict', 'orcid_unmatched'])
    expect(r.added).toEqual([{ name: 'Kurt Godel', orcid: '0000-0001-2345-6789' }])
    expect(r.contributors[0]!.orcid).toBe('0000-0002-0000-0001')
  })

  it('matches a family name that gained a second part', () => {
    const r = mergeOrcids(
      [{ kind: 'person', givenName: 'Adrian', familyName: 'Meier', role: 'author' }],
      [author('Adrian Meier-Ernst', 'Adrian', 'Meier-Ernst', '0000-0002-8191-2962')],
    )
    expect(r.contributors[0]!.orcid).toBe('https://orcid.org/0000-0002-8191-2962')
  })

  it('tells two authors of one family apart by their given initial', () => {
    const r = mergeOrcids(
      [
        { kind: 'person', givenName: 'Marie', familyName: 'Curie', role: 'author' },
        { kind: 'person', givenName: 'Pierre', familyName: 'Curie', role: 'author' },
      ],
      [author('Pierre Curie', 'Pierre', 'Curie', '0000-0001-2345-6789')],
    )
    expect(r.contributors[1]!.orcid).toBe('https://orcid.org/0000-0001-2345-6789')
    expect(r.contributors[0]).not.toHaveProperty('orcid')
  })

  it('gives nobody an ORCID whose given initial or family name is another person’s', () => {
    const r = mergeOrcids(
      [
        { kind: 'person', givenName: 'Laura Marika', familyName: 'Vowels', role: 'author' },
        { kind: 'person', givenName: 'Igor', familyName: 'de Almeida', role: 'author' },
      ],
      [
        author('Matthew J Vowels', 'Matthew J', 'Vowels', '0000-0002-8811-1156'),
        author('Mallika De', 'Mallika', 'De', '0000-0002-5402-3385'),
      ],
    )
    expect(r.added).toEqual([])
    expect(r.flags).toEqual(['orcid_unmatched'])
  })
})

describe('version pages', () => {
  it("lists a version showing the plain DOI where Crossref has the version's own", async () => {
    preprint('abcde', { versions: [1, 2] })
    sqlite
      .prepare(`UPDATE preprint_versions SET doi = ? WHERE preprint_id = 'abcde'`)
      .run(`${P}/osf.io/abcde`)
    deposit(`${P}/osf.io/abcde`, 'https://osf.io/abcde_v1')
    deposit(`${P}/osf.io/abcde_v2`, 'https://osf.io/abcde_v2')
    const { versionDoiFixes } = await run()
    expect(versionDoiFixes).toEqual([
      {
        versionId: 'abcde_v2',
        preprintId: 'abcde',
        version: 2,
        state: 'published',
        shows: `${P}/osf.io/abcde`,
        doi: `${P}/osf.io/abcde_v2`,
      },
    ])
  })
})

describe('a version OSF never registered', () => {
  it("is registered with PsyArXiv's full record, and the other versions link to it", async () => {
    preprint('nnnnn', { versions: [1, 2] })
    preprint('wwwww', { versions: [1], state: 'withdrawn' })
    version('nnnnn', 3, { doi: `${P}/osf.io/nnnnn` })
    const v2 = deposit(`${P}/osf.io/nnnnn_v2`, 'https://osf.io/nnnnn_v2')
    const { items } = await run()
    const v1 = item(items, `${P}/osf.io/nnnnn_v1`)
    expect(v1).toMatchObject({ outcome: 'send', changes: ['new_doi'], role: 'v1' })
    expect(v1.depositId).toBeUndefined()
    expect(v1.input).toMatchObject({
      url: `${APP}/preprint/nnnnn/v1`,
      itemNumber: 'osf.io/nnnnn_v1',
      title: 'Clean title of nnnnn v1',
    })
    expect(item(items, v2.doi).input!.relations).toContainEqual({
      relationshipType: 'isVersionOf',
      identifierType: 'doi',
      identifier: v1.doi,
    })
    expect(items.map((i) => i.doi)).not.toContain(`${P}/osf.io/wwwww_v1`)
    expect(items.map((i) => i.doi)).not.toContain(`${P}/osf.io/nnnnn_v3`)
  })
})

describe("a DOI PsyArXiv registered after Doily's copy", () => {
  it('is linked to, and not registered again', async () => {
    preprint('rrrrr', { versions: [1, 2] })
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version, kind, doi, status)
         VALUES ('rrrrr_v1', 'rrrrr', 1, 'version', ?, 'registered')`,
      )
      .run(`${P}/osf.io/rrrrr_v1`)
    const v2 = deposit(`${P}/osf.io/rrrrr_v2`, 'https://osf.io/rrrrr_v2')
    const { items } = await run()
    expect(items.map((i) => i.doi)).not.toContain(`${P}/osf.io/rrrrr_v1`)
    expect(item(items, v2.doi).input!.relations).toContainEqual({
      relationshipType: 'isVersionOf',
      identifierType: 'doi',
      identifier: `${P}/osf.io/rrrrr_v1`,
    })
  })
})

describe('xmlSafe', () => {
  it('turns U+FFFE back into a hyphen and drops what XML refuses', () => {
    expect(xmlSafe({ a: ['self\uFFFEesteem', 'x\u0001y\u000Bz'], n: 1 })).toEqual({
      a: ['self-esteem', 'xyz'],
      n: 1,
    })
  })
})
