import { describe, expect, it } from 'vitest'

import { HttpError } from '../http'
import {
  authorFilter,
  build,
  publicRecord,
  type PreprintRecord,
  type PreprintVersion,
} from './search'

const file = (v: number, rev = 1) => ({
  fileUrl: `/files/osf/abcde_v${v}/${rev}/m.pdf`,
  viewUrl: `/files/osf/abcde_v${v}/${rev}/m.pdf`,
  osfFileUrl: `https://osf.io/download/x${v}/?revision=${rev}`,
})

const version = (v: number, state: PreprintVersion['state']): PreprintVersion => ({
  version: v,
  title: 't',
  doi: null,
  postedAt: null,
  state,
  withdrawnAt: null,
  fileName: 'm.pdf',
  contentType: 'application/pdf',
  withdrawalReason: null,
  fileRevisions: 2,
  metrics: { views: 0, downloads: 0, osf: null, site: { views: 0, downloads: 0, reads: 0 } },
  ...file(v, 2),
  subVersions: [1, 2].map((n) => ({
    label: `${v}.${n}`,
    revision: n,
    postedAt: null,
    size: null,
    fileName: 'm.pdf',
    contentType: 'application/pdf',
    ...file(v, n),
  })),
})

const record = (state: PreprintRecord['state'], versions: PreprintVersion[]) =>
  ({ id: 'abcde', state, version: 2, ...file(2, 2), versions }) as unknown as PreprintRecord

const links = (r: PreprintRecord) =>
  r.versions.flatMap((v) => [v, ...v.subVersions]).map((x) => [x.fileUrl, x.viewUrl, x.osfFileUrl])

describe('publicRecord', () => {
  it('leaves a published preprint alone', () => {
    const rec = record('published', [version(2, 'published'), version(1, 'published')])
    expect(publicRecord(rec)).toEqual(rec)
  })

  it('drops the file links of a withdrawn version, sub-versions included', () => {
    const out = publicRecord(
      record('published', [version(2, 'published'), version(1, 'withdrawn')]),
    )
    expect(out.fileUrl).toBe(file(2, 2).fileUrl)
    expect(out.versions[0]!.fileUrl).toBe(file(2, 2).fileUrl)
    const old = out.versions[1]!
    expect([old.fileUrl, old.viewUrl, old.osfFileUrl]).toEqual([null, null, null])
    expect(old.subVersions.every((s) => !s.fileUrl && !s.viewUrl && !s.osfFileUrl)).toBe(true)
    expect(old.fileName).toBe('m.pdf')
  })

  it('drops every file link of a withdrawn preprint', () => {
    const out = publicRecord(
      record('withdrawn', [version(2, 'withdrawn'), version(1, 'withdrawn')]),
    )
    expect(out.fileUrl).toBeNull()
    expect(out.viewUrl).toBeNull()
    expect(
      links(out)
        .flat()
        .every((x) => x === null),
    ).toBe(true)
  })

  it('keeps only the dates, DOIs and reason of a removed preprint', () => {
    const rec = record('removed', [version(2, 'removed'), version(1, 'removed')])
    const out = publicRecord({ ...rec, removalReason: 'Court order', abstract: 'secret' })
    expect(out.title).toBe('Removed preprint')
    expect(out.abstract).toBeNull()
    expect(out.authors).toEqual([])
    expect(out.removalReason).toBe('Court order')
    expect(out.versions.map((v) => v.title)).toEqual(['Removed preprint', 'Removed preprint'])
    expect(
      links(out)
        .flat()
        .every((x) => x === null),
    ).toBe(true)
  })
})

describe('build', () => {
  it('filters open data and preregistration either way', () => {
    expect(build({ hasData: true }).where).toContain("p.data_status = 'available'")
    expect(build({ hasData: false }).where).toContain("p.data_status IS NOT 'available'")
    expect(build({ hasPrereg: false }).where).toContain("p.prereg_status IS NOT 'available'")
    expect(build({}).where).toEqual(['p.state = ?'])
  })

  it('answers a malformed query with 400', () => {
    expect(() => build({ q: 'title:(' })).toThrow(HttpError)
  })
})

describe('authorFilter', () => {
  it('reads ORCIDs, bare OSF ids, and braces from the docs', () => {
    expect(authorFilter('0000-0002-7971-1678')).toEqual({ orcid: '0000-0002-7971-1678' })
    expect(authorFilter('{0000-0002-7971-1678}')).toEqual({ orcid: '0000-0002-7971-1678' })
    expect(authorFilter('https://orcid.org/0000-0002-7971-1678')).toEqual({
      orcid: '0000-0002-7971-1678',
    })
    expect(authorFilter('{ph9rr}')).toEqual({ personId: 'osf:ph9rr' })
    expect(authorFilter('{osf:ph9rr}')).toEqual({ personId: 'osf:ph9rr' })
    expect(authorFilter('osf:ph9rr')).toEqual({ personId: 'osf:ph9rr' })
    const uuid = '3f2b8c1e-9a4d-4e2f-8b1a-2c3d4e5f6a7b'
    expect(authorFilter(uuid)).toEqual({ personId: uuid })
  })
})
