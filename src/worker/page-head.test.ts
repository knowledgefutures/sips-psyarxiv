import { describe, expect, it } from 'vitest'

import type { PreprintRecord, PreprintVersion } from './catalog/search'
import { SITE_IMAGE_PATH } from './og/card'
import { describe as describeAbstract, versionHead, type VersionPage } from './page-head'

const v1 = {
  version: 1,
  title: 'First title',
  doi: '10.31234/abcde_v1',
  postedAt: '2025-03-01 10:00:00',
  fileUrl: '/preprint/abcde/v2.pdf',
  fileName: 'paper.pdf',
  contentType: 'application/pdf',
} as PreprintVersion
const v2 = { ...v1, version: 2, title: 'A study of "things" & <stuff>', doi: '10.31234/abcde_v2' }

const rec = {
  id: 'abcde',
  title: v2.title,
  version: 2,
  firstPostedAt: '2025-03-01 10:00:00',
  baseDoi: '10.31234/abcde',
  purgedAt: null,
  abstract: 'We  looked\nat things.',
  authors: [
    { name: 'Ada Lovelace', orcid: '0000-0002-1825-0097', affiliation: 'Analytical Society' },
    { name: 'Grace Hopper', orcid: null, affiliation: null },
  ],
  tags: ['memory', 'attention'],
  language: 'en',
  license: { id: 'cc-by', name: 'CC BY 4.0' },
  versions: [v1, v2],
} as unknown as PreprintRecord

function page(over: Partial<VersionPage> = {}): VersionPage {
  return {
    rec,
    shown: rec,
    version: v2,
    file: v2,
    revision: null,
    base: 'https://www.psyarxiv.org',
    ...over,
  }
}

const meta = (tags: string[], name: string) =>
  tags
    .filter((t) => t.includes(`name="${name}"`) || t.includes(`property="${name}"`))
    .map((t) => /content="([^"]*)"/.exec(t)?.[1])

describe('versionHead', () => {
  it('gives Scholar the tags it reads, authors with their ORCID and institution in order', () => {
    const tags = versionHead(page())
    const authorTags = tags.filter((t) => /citation_author/.test(t)).map((t) => t.split('"')[1])
    expect(authorTags).toEqual([
      'citation_author',
      'citation_author_orcid',
      'citation_author_institution',
      'citation_author',
    ])
    expect(meta(tags, 'citation_publication_date')).toEqual(['2025/03/01'])
    expect(meta(tags, 'citation_pdf_url')).toEqual([
      'https://www.psyarxiv.org/preprint/abcde/v2.pdf',
    ])
    expect(meta(tags, 'citation_keywords')).toEqual(['memory; attention'])
    expect(meta(tags, 'dc.rights')).toEqual(['https://creativecommons.org/licenses/by/4.0/'])
  })

  it("points link previews at the version's own share image, large", () => {
    const tags = versionHead(page())
    const [image] = meta(tags, 'og:image')
    expect(image).toMatch(/^https:\/\/www\.psyarxiv\.org\/og\/abcde\/[0-9a-z]+\.png$/)
    expect(meta(tags, 'og:image:width')).toEqual(['1200'])
    expect(meta(tags, 'og:image:height')).toEqual(['630'])
    expect(meta(tags, 'twitter:card')).toEqual(['summary_large_image'])
    // A title the share image's fonts can't draw gets the site's image.
    const cjk = { ...rec, title: '神経心理学誌' }
    const own = versionHead(
      page({ rec: cjk, shown: cjk, version: { ...v2, title: '神経心理学誌' } }),
    )
    expect(meta(own, 'og:image')).toEqual([`https://www.psyarxiv.org${SITE_IMAGE_PATH}`])
  })

  it('cites the base DOI on the latest version and its own DOI on an older one', () => {
    expect(meta(versionHead(page()), 'citation_doi')).toEqual(['10.31234/abcde'])
    const older = versionHead(page({ version: v1, file: v1 }))
    expect(meta(older, 'citation_doi')).toEqual(['10.31234/abcde_v1'])
    expect(older.some((t) => t.startsWith('<link rel="latest-version"'))).toBe(true)
  })

  it('escapes attributes and keeps the JSON-LD inside its script tag', () => {
    const tags = versionHead(page())
    expect(meta(tags, 'citation_title')).toEqual(['A study of &quot;things&quot; &amp; &lt;stuff>'])
    const ld = tags.find((t) => t.startsWith('<script type="application/ld+json">'))!
    expect(ld).not.toContain('<stuff>')
    const data = JSON.parse(ld.replace(/^<script[^>]*>|<\/script>$/g, ''))
    expect(data['@type']).toBe('ScholarlyArticle')
    expect(data.author[0].sameAs).toBe('https://orcid.org/0000-0002-1825-0097')
  })

  it('links no PDF that is not on this host', () => {
    const osf = { ...v2, fileUrl: 'https://osf.io/download/x' }
    expect(meta(versionHead(page({ version: osf, file: osf })), 'citation_pdf_url')).toEqual([])
  })

  it('keeps a purged preprint out of search engines, with nothing to cite', () => {
    const tags = versionHead(page({ rec: { ...rec, purgedAt: '2026-01-01' } }))
    expect(tags.some((t) => t.includes('citation_'))).toBe(false)
    expect(tags).toContain('<meta name="robots" content="noindex">')
  })
})

describe('describe', () => {
  it('puts the abstract on one line and cuts it at a word', () => {
    expect(describeAbstract('a  b\nc')).toBe('a b c')
    const long = describeAbstract('word '.repeat(100), 50)
    expect(long.length).toBeLessThanOrEqual(51)
    expect(long.endsWith('word…')).toBe(true)
  })
})
