/**
 * Public pages that need the server:
 *
 *  - `/` and `/preprint/:id/v<n>` carry their API data inline (src/shared/preload.ts), so the
 *    entry pages render without a second round trip. The data comes from the public API's
 *    own handlers, through its edge cache, so it is byte-for-byte what `/api/v1` serves and
 *    warms the same cache entries.
 *  - Preprint pages also carry citation metadata (Google Scholar reads the server's HTML, not
 *    the SPA's), for the version shown: each version is its own page.
 *  - `/preprint/:id` redirects to the latest version; OSF's address forms (`<id>_v<n>`,
 *    `/preprints/psyarxiv/<id>`) redirect permanently. See src/shared/preprint-urls.ts.
 *  - `/policies`, `/faq`, and `/faqs` redirect to their pages under `/about`.
 *  - robots.txt.
 *
 * Everything else falls through to the static files and the SPA shell (index.ts `notFound`).
 */
import { Hono, type Context } from 'hono'

import { documentKind } from '~/shared/documents'
import { citationDoi } from '~/shared/dois'
import {
  HOME_RECENT_QUERY,
  PRELOAD_ELEMENT_ID,
  preloadKey,
  serialisePreload,
  type PreloadEntry,
} from '~/shared/preload'
import {
  parseVersionSegment,
  preprintPath,
  splitVersionedId,
  versionSegment,
} from '~/shared/preprint-urls'

import { recordAtVersion, type PreprintRecord } from '../catalog/search'
import type { AppEnv } from '../env'
import { onCanonicalHost } from '../hosting'
import { HttpError } from '../http'
import { v1 } from './v1'

/**
 * The public API on its real path, so internal requests share its cache keys. Its errors keep
 * their status (index.ts's `onError` doesn't reach this app), so a missing record is a 404.
 */
const api = new Hono<AppEnv>().route('/api/v1', v1)
api.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status)
  console.error('[pages] inline data failed', c.req.path, err)
  return c.json({ error: 'failed' }, 500)
})

/**
 * An API response for inlining. `status` tells "there is no such record" (404) from a failure
 * (anything else, or 0 when the request threw), which must not be reported as not found.
 */
async function apiFetch<T>(
  c: Context<AppEnv>,
  path: string,
): Promise<{ status: number; data: T | null }> {
  try {
    const res = await api.request(path, { method: 'GET' }, c.env, c.executionCtx)
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : null }
  } catch (err) {
    console.error('[pages] inline data failed', path, err)
    return { status: 0, data: null }
  }
}

async function apiJson<T>(c: Context<AppEnv>, path: string): Promise<T | null> {
  return (await apiFetch<T>(c, path)).data
}

function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/**
 * The shell with extra head content and inline data. The HTML is never cached by browsers or
 * the edge (it must not outlive the deploy whose assets it names); the data inside it is
 * already edge-cached. `status` 404 serves the same shell, whose app shows its own not-found
 * page, with a status crawlers and link checkers can read.
 */
function render(
  shell: Response,
  opts: { title?: string; head?: string; preload: PreloadEntry[]; status?: number },
): Response {
  const rewritten = new HTMLRewriter()
    .on('title', {
      element(el) {
        if (opts.title) el.setInnerContent(opts.title)
      },
    })
    .on('head', {
      element(el) {
        if (opts.head) el.append(opts.head, { html: true })
      },
    })
    .on('body', {
      element(el) {
        if (opts.preload.length) {
          el.append(
            `<script id="${PRELOAD_ELEMENT_ID}" type="application/json">${serialisePreload(opts.preload)}</script>`,
            { html: true },
          )
        }
      },
    })
    .transform(shell)
  const out = new Response(rewritten.body, {
    status: opts.status ?? rewritten.status,
    headers: rewritten.headers,
  })
  out.headers.delete('ETag')
  out.headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
  return out
}

/** The shell alone: the SPA decides what to show (its own not-found page, say). */
async function shellOnly(c: Context<AppEnv>, status?: number): Promise<Response> {
  return render(await c.env.ASSETS.fetch(new URL('/index.html', c.req.url)), {
    preload: [],
    ...(status ? { status } : {}),
  })
}

/**
 * A redirect that keeps the query string. Short browser caching: the 302 to the latest
 * version changes when a version is added.
 */
function redirect(c: Context<AppEnv>, path: string, status: 301 | 302): Response {
  const search = new URL(c.req.url).search
  return new Response(null, {
    status,
    headers: {
      Location: path + search,
      'Cache-Control': status === 301 ? 'public, max-age=86400' : 'public, max-age=60',
    },
  })
}

/** OSF's forms of a preprint's address, `<id>` or `<id>_v<n>`, to ours, permanently. */
function legacyRedirect(c: Context<AppEnv>, raw: string): Response {
  const split = splitVersionedId(raw)
  return redirect(c, split ? preprintPath(split.id, split.version) : preprintPath(raw), 301)
}

export const pages = new Hono<AppEnv>()
  .get('/robots.txt', (c) =>
    c.text(
      // Only APP_URL's host is for search engines; the console's own hostname for it is not.
      c.env.INDEXING === 'on' && onCanonicalHost(c.env, c.req.url)
        ? `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /staff\nDisallow: /moderation\nDisallow: /admin\n\nSitemap: ${c.env.APP_URL}/sitemap.xml\n`
        : // Staging, and production until indexing is turned on, stay out of search engines.
          'User-agent: *\nDisallow: /\n',
    ),
  )

  .get('/', async (c) => {
    const [shell, stats, recent] = await Promise.all([
      c.env.ASSETS.fetch(new URL('/index.html', c.req.url)),
      apiJson(c, '/api/v1/stats'),
      apiJson(c, `/api/v1/preprints?${HOME_RECENT_QUERY}`),
    ])
    const preload: PreloadEntry[] = []
    if (stats) preload.push({ key: preloadKey.stats(), data: stats })
    if (recent) preload.push({ key: preloadKey.search(HOME_RECENT_QUERY), data: recent })
    return render(shell, { preload })
  })

  // Short and old addresses of the About pages.
  .get('/policies', (c) => redirect(c, '/about/policies', 301))
  .get('/faq', (c) => redirect(c, '/about/faq', 301))
  .get('/faqs', (c) => redirect(c, '/about/faq', 301))

  // OSF's addresses for a preprint, kept working: `/preprints/psyarxiv/<id>[_v<n>][/…]`.
  .get('/preprints/psyarxiv/:id/*', (c) => legacyRedirect(c, c.req.param('id')))
  .get('/preprints/psyarxiv/:id', (c) => legacyRedirect(c, c.req.param('id')))

  // The work: redirect to its latest version. 302, because the target moves when a version is
  // added; the record comes through the API's edge cache, so this costs no database read.
  .get('/preprint/:id', async (c) => {
    const id = c.req.param('id')
    if (splitVersionedId(id)) return legacyRedirect(c, id)
    const { status, data: rec } = await apiFetch<PreprintRecord>(
      c,
      `/api/v1/preprints/${encodeURIComponent(id)}`,
    )
    if (status === 404) return shellOnly(c, 404)
    // A failure: the app retries and shows its error page.
    if (!rec) return shellOnly(c)
    return redirect(c, preprintPath(rec.id, rec.version), 302)
  })

  // One version (or an earlier file of one, `v2.1`): its own page, canonical to itself, with
  // its own DOI and file for Scholar.
  .get('/preprint/:id/:version', async (c) => {
    const id = c.req.param('id')
    if (splitVersionedId(id)) return legacyRedirect(c, id)
    const segment = c.req.param('version')
    const parsed = parseVersionSegment(segment)
    if (!parsed) return shellOnly(c, 404)
    const { version: n, sub: r } = parsed
    if (segment !== versionSegment(n, r)) return redirect(c, preprintPath(id, n, r), 301)

    const [shell, { status, data: rec }] = await Promise.all([
      c.env.ASSETS.fetch(new URL('/index.html', c.req.url)),
      apiFetch<PreprintRecord>(c, `/api/v1/preprints/${encodeURIComponent(id)}`),
    ])
    if (status === 404) return render(shell, { preload: [], status: 404 })
    if (!rec) return render(shell, { preload: [] })
    const v = rec.versions.find((x) => x.version === n)
    // No such version: the app's "version not found", with the record so it can link the latest.
    const subs = v?.subVersions ?? []
    const sub = r == null ? null : subs.find((s) => s.revision === r)
    // No such version or sub-version: the app's "not found", with the record so it can link the
    // latest.
    if (!v || (r != null && !sub))
      return render(shell, { preload: [{ key: preloadKey.preprint(id), data: rec }], status: 404 })
    // A version's last file is the version itself.
    if (sub && sub === subs.at(-1)) return redirect(c, preprintPath(id, n), 301)

    const base = c.env.APP_URL
    const url = `${base}${preprintPath(rec.id, n, r)}`
    // The version's own authors and affiliations, as given for it.
    const shown = recordAtVersion(rec, n) ?? rec
    const title = v.title || rec.title
    const file = sub ?? v
    // The latest version cites the base once it is real; an older one its own DOI.
    const doi = citationDoi(n === rec.version, rec.baseDoi, v.doi)
    // Scholar's full-text link: our copy of this file, when it is a PDF (withdrawn files stay
    // readable; the public record has no links to removed ones). Scholar wants the PDF on the
    // page's own host, so a version still read from OSF (not copied yet) gets none.
    const pdf =
      file.fileUrl?.startsWith('/') &&
      documentKind(file.contentType ?? null, file.fileName ?? null) === 'pdf'
        ? file.fileUrl
        : null
    const meta: [string, string][] = [
      ['citation_title', title],
      // Scholar reads an author's ORCID and institution from the tags right after their name.
      ...shown.authors.flatMap((a): [string, string][] => [
        ['citation_author', a.name],
        ...(a.orcid
          ? [['citation_author_orcid', `https://orcid.org/${a.orcid}`] as [string, string]]
          : []),
        ...(a.affiliation
          ? [['citation_author_institution', a.affiliation] as [string, string]]
          : []),
      ]),
      ['citation_publication_date', (rec.firstPostedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_online_date', (file.postedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_publisher', 'PsyArXiv'],
      ['citation_technical_report_institution', 'PsyArXiv'],
      ['citation_abstract_html_url', url],
      ...(doi ? [['citation_doi', doi] as [string, string]] : []),
      ...(pdf ? [['citation_pdf_url', base + pdf] as [string, string]] : []),
      ['dc.title', title],
      ['dc.type', 'Preprint'],
      ['og:title', title],
      ['og:type', 'article'],
      ['og:url', url],
      ['og:site_name', 'PsyArXiv'],
      ['og:description', (shown.abstract ?? '').slice(0, 300)],
      ['twitter:card', 'summary'],
    ]
    // A purged preprint has no metadata left: none to cite, and out of search engines.
    const purged = !!rec.purgedAt
    const tags = (purged ? [] : meta)
      .filter(([, value]) => value)
      .map(([k, value]) =>
        k.startsWith('og:')
          ? `<meta property="${k}" content="${attr(value)}">`
          : `<meta name="${k}" content="${attr(value)}">`,
      )
    tags.push(`<link rel="canonical" href="${attr(url)}">`)
    if (purged) tags.push('<meta name="robots" content="noindex">')
    // RFC 5829 version links, so an older version or file points at the latest.
    if (n !== rec.version || sub)
      tags.push(
        `<link rel="latest-version" href="${attr(`${base}${preprintPath(rec.id, rec.version)}`)}">`,
      )

    return render(shell, {
      title: `${title} | PsyArXiv`,
      head: `\n    ${tags.join('\n    ')}\n`,
      preload: [{ key: preloadKey.preprint(id), data: rec }],
    })
  })

  // Anything deeper under /preprint/ is not a page.
  .get('/preprint/*', (c) => shellOnly(c, 404))
