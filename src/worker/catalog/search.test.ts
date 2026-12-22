import { describe, expect, it } from 'vitest'

import { HttpError } from '../http'
import {
  authorFilter,
  build,
  fileLinks,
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
  abstract: null,
  metadata: null,
  doi: null,
  doiPending: false,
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

const record = (
  state: PreprintRecord['state'],
  versions: PreprintVersion[],
  filesAvailable = true,
) =>
  ({
    id: 'abcde',
    title: 'Memory and sleep',
    abstract: 'An abstract',
    authors: [{ id: 'p1', name: 'Ada' }],
    state,
    version: 2,
    filesAvailable,
    ...file(2, 2),
    versions,
  }) as unknown as PreprintRecord

const links = (r: PreprintRecord) =>
  r.versions.flatMap((v) => [v, ...v.subVersions]).map((x) => [x.fileUrl, x.viewUrl, x.osfFileUrl])

describe('publicRecord', () => {
  it('leaves a published preprint alone', () => {
    const rec = record('published', [version(2, 'published'), version(1, 'published')])
    expect(publicRecord(rec)).toEqual(rec)
  })

  it('keeps the files of withdrawn versions and preprints', () => {
    const rec = record('withdrawn', [version(2, 'withdrawn'), version(1, 'withdrawn')])
    expect(publicRecord(rec)).toEqual(rec)
  })

  it('keeps the metadata of a preprint withdrawn with its files removed, with no file links', () => {
    const rec = record('withdrawn', [version(2, 'withdrawn'), version(1, 'withdrawn')], false)
    const out = publicRecord(rec)
    expect(out.filesAvailable).toBe(false)
    expect(out.title).toBe('Memory and sleep')
    expect(out.abstract).toBe('An abstract')
    expect(out.authors).toEqual([{ id: 'p1', name: 'Ada' }])
    expect(out.versions.map((v) => v.title)).toEqual(['t', 't'])
    expect([out.fileUrl, out.viewUrl]).toEqual([null, null])
    expect(out.versions.every((v) => v.subVersions.length === 0 && v.fileName === null)).toBe(true)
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

describe('fileLinks', () => {
  const pdf = '/preprint/abc12/v1.2.pdf'

  it("links and shows our copy of an OSF PDF beside its version's page", () => {
    expect(
      fileLinks({ file_name: 'm.pdf', content_type: 'application/pdf' }, 'abc12_v1', 2, pdf),
    ).toEqual({
      fileUrl: pdf,
      fileName: 'm.pdf',
      contentType: 'application/pdf',
      viewUrl: pdf,
    })
  })

  it('links any other file under /files', () => {
    expect(fileLinks({ file_name: 'm.docx', content_type: null }, 'abc12_v1', 2, pdf)).toEqual({
      fileUrl: '/files/osf/abc12_v1/2/m.docx',
      fileName: 'm.docx',
      contentType: null,
      viewUrl: null,
    })
  })

  it('gives no link to a file never copied: nothing is served from OSF', () => {
    expect(fileLinks(undefined, 'abc12_v1', 2, pdf)).toEqual({
      fileUrl: null,
      fileName: null,
      contentType: null,
      viewUrl: null,
    })
  })
})
