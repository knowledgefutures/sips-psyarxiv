/**
 * The `<head>` of a preprint version's page, for readers that don't run the SPA: Google Scholar
 * (Highwire `citation_*` tags, the ones its inclusion guidelines name), reference managers
 * (Zotero reads `citation_*` and Dublin Core), search engines (description, canonical,
 * schema.org `ScholarlyArticle`) and link previews (Open Graph).
 *
 * Every version is its own page, canonical to itself, citing its own authors, file and DOI.
 */
import { documentKind } from '~/shared/documents'
import { citationDoi } from '~/shared/dois'
import { SITE_NAME } from '~/shared/page-title'
import { preprintPath } from '~/shared/preprint-urls'
import { ccLicense } from '~/shared/record-display'

import type { PreprintRecord, PreprintVersion } from './catalog/search'
import { imagePath, OG_HEIGHT, OG_WIDTH, preprintCard, SITE_IMAGE_PATH } from './og/card'

export function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/** The Open Graph image properties, for an image at the absolute `url`. */
export function siteImageMeta(url: string, alt: string): [string, string][] {
  return [
    ['og:image', url],
    ['og:image:type', 'image/png'],
    ['og:image:width', String(OG_WIDTH)],
    ['og:image:height', String(OG_HEIGHT)],
    ['og:image:alt', alt],
  ]
}

/**
 * Every other page's share image: the site card, as tags for the shell's `<head>` (index.ts and
 * routes/pages.ts add them; the shell can't, not knowing its host).
 */
export function siteImageTags(base: string): string {
  return siteImageMeta(
    `${base}${SITE_IMAGE_PATH}`,
    'PsyArXiv: a free, moderated preprint service for psychology',
  )
    .map(([k, v]) => `<meta property="${k}" content="${attr(v)}">`)
    .join('\n    ')
}

/** `2024-08-23 17:00:34` → `2024/08/23`, the form Scholar asks for; '' for none. */
const slashDate = (d: string | null | undefined) => (d ?? '').slice(0, 10).replace(/-/g, '/')
const isoDate = (d: string | null | undefined) => (d ?? '').slice(0, 10)

/** A description for search results and previews: the abstract's start, on one line. */
export function describe(abstract: string | null | undefined, max = 300): string {
  const s = (abstract ?? '').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40))}…`
}

export interface VersionPage {
  rec: PreprintRecord
  /** The record as of the version shown: its own authors, abstract and keywords. */
  shown: PreprintRecord
  version: PreprintVersion
  /** The file shown: the version itself, or an earlier file of it. */
  file: {
    fileUrl: string | null
    fileName: string | null
    contentType: string | null
    postedAt: string | null
  }
  /** The earlier file of the version shown (`v2.1` is 1), or null for the version itself. */
  revision: number | null
  /** APP_URL. */
  base: string
}

export function versionTitle({ rec, version }: Pick<VersionPage, 'rec' | 'version'>): string {
  return version.title || rec.title
}

/** The tags, one per line, ready to append to `<head>`. */
export function versionHead(page: VersionPage): string[] {
  const { rec, shown, version, file, base } = page
  const n = version.version
  const url = `${base}${preprintPath(rec.id, n, page.revision)}`
  const tags: string[] = [`<link rel="canonical" href="${attr(url)}">`]
  // RFC 5829: an older version or file points at the latest.
  if (n !== rec.version || page.revision != null) {
    tags.push(
      `<link rel="latest-version" href="${attr(`${base}${preprintPath(rec.id, rec.version)}`)}">`,
    )
  }
  // A purged preprint has no metadata left: none to cite, and out of search engines.
  if (rec.purgedAt) return [...tags, '<meta name="robots" content="noindex">']

  const title = versionTitle(page)
  const description = describe(shown.abstract)
  // The latest version cites the base once it is real; an older one its own DOI.
  const doi = citationDoi(n === rec.version, rec.baseDoi, version.doi)
  // Scholar's full-text link: our copy of this file, when it is a PDF (withdrawn files stay
  // readable; the public record has no links to removed ones). Scholar wants the PDF on the
  // page's own host, so a version still read from OSF (not copied yet) gets none.
  const pdf =
    file.fileUrl?.startsWith('/') && documentKind(file.contentType, file.fileName) === 'pdf'
      ? `${base}${file.fileUrl}`
      : null
  const license = ccLicense(shown.license?.name)
  const keywords = shown.tags.join('; ')

  const named: [string, string | null | undefined][] = [
    ['description', description],
    ['citation_title', title],
    // Scholar reads an author's ORCID and institution from the tags right after their name.
    ...shown.authors.flatMap((a): [string, string | null][] => [
      ['citation_author', a.name],
      ['citation_author_orcid', a.orcid ? `https://orcid.org/${a.orcid}` : null],
      ['citation_author_institution', a.affiliation],
    ]),
    ['citation_publication_date', slashDate(rec.firstPostedAt)],
    ['citation_online_date', slashDate(file.postedAt)],
    ['citation_publisher', SITE_NAME],
    ['citation_technical_report_institution', SITE_NAME],
    ['citation_abstract_html_url', url],
    ['citation_abstract', shown.abstract?.trim()],
    ['citation_keywords', keywords],
    ['citation_language', shown.language],
    ['citation_doi', doi],
    ['citation_pdf_url', pdf],
    ['dc.title', title],
    ...shown.authors.map((a): [string, string] => ['dc.creator', a.name]),
    ['dc.date', isoDate(rec.firstPostedAt)],
    ['dc.type', 'Preprint'],
    ['dc.publisher', SITE_NAME],
    ['dc.identifier', doi ? `doi:${doi}` : url],
    ['dc.language', shown.language],
    ['dc.rights', license?.deed ?? shown.license?.name],
    ['twitter:card', 'summary_large_image'],
  ]
  // The share image (routes/og.ts): this version's own card, or the site's.
  const image = `${base}${imagePath(rec.id, n, preprintCard(rec, shown, version))}`
  const social: [string, string | null | undefined][] = [
    ['og:title', title],
    ['og:type', 'article'],
    ['og:url', url],
    ['og:site_name', SITE_NAME],
    ['og:description', description],
    ...siteImageMeta(image, title),
  ]
  for (const [k, v] of named) if (v) tags.push(`<meta name="${k}" content="${attr(v)}">`)
  for (const [k, v] of social) if (v) tags.push(`<meta property="${k}" content="${attr(v)}">`)
  tags.push(
    `<script type="application/ld+json">${jsonLd(page, { title, url, doi, description, license: license?.deed ?? null })}</script>`,
  )
  return tags
}

/** schema.org `ScholarlyArticle`, for search engines' structured data. */
function jsonLd(
  { rec, shown, version }: VersionPage,
  m: {
    title: string
    url: string
    doi: string | null
    description: string
    license: string | null
  },
): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ScholarlyArticle',
    headline: m.title.slice(0, 110),
    name: m.title,
    url: m.url,
    ...(m.doi
      ? { identifier: `https://doi.org/${m.doi}`, sameAs: `https://doi.org/${m.doi}` }
      : {}),
    ...(m.description ? { description: m.description } : {}),
    author: shown.authors.map((a) => ({
      '@type': 'Person',
      name: a.name,
      ...(a.orcid ? { sameAs: `https://orcid.org/${a.orcid}` } : {}),
      ...(a.affiliation ? { affiliation: { '@type': 'Organization', name: a.affiliation } } : {}),
    })),
    ...(rec.firstPostedAt ? { datePublished: isoDate(rec.firstPostedAt) } : {}),
    ...(version.postedAt ? { dateModified: isoDate(version.postedAt) } : {}),
    ...(shown.tags.length ? { keywords: shown.tags.join(', ') } : {}),
    ...(shown.language ? { inLanguage: shown.language } : {}),
    ...(m.license ? { license: m.license } : {}),
    isAccessibleForFree: true,
    publisher: { '@type': 'Organization', name: SITE_NAME },
  }
  // Nothing in it can close the script tag.
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
