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
 *    `/preprints/psyarxiv/<id>`) redirect permanently. OSF's short links at the root (`/<id>`,
 *    `/<id>_v<n>`) and its download links redirect temporarily. See src/shared/preprint-urls.ts.
 *  - `/policies`, `/faq`, and `/faqs` redirect to their pages under `/about`.
 *
 * Everything else falls through to the static files and the SPA shell (index.ts `notFound`).
 */
import { Hono, type Context, type Next } from 'hono'

import { pageTitle } from '~/shared/page-title'
import {
  HOME_RECENT_QUERY,
  PRELOAD_ELEMENT_ID,
  preloadKey,
  serialisePreload,
  type PreloadEntry,
} from '~/shared/preload'
import {
  legacyRootId,
  parseVersionSegment,
  preprintPath,
  splitVersionedId,
  versionSegment,
} from '~/shared/preprint-urls'

import { recordAtVersion, type PreprintRecord } from '../catalog/search'
import type { AppEnv } from '../env'
import { HttpError } from '../http'
import { attr, siteImageTags, versionHead, versionTitle } from '../page-head'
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
export async function apiFetch<T>(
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

export async function apiJson<T>(c: Context<AppEnv>, path: string): Promise<T | null> {
  return (await apiFetch<T>(c, path)).data
}

/**
 * The shell with extra head content and inline data. The HTML is never cached by browsers or
 * the edge (it must not outlive the deploy whose assets it names); the data inside it is
 * already edge-cached. `status` 404 serves the same shell, whose app shows its own not-found
 * page, with a status crawlers and link checkers can read.
 */
function render(
  shell: Response,
  opts: {
    /** APP_URL, for the site image's address. */
    base: string
    title?: string
    head?: string
    preload: PreloadEntry[]
    status?: number
    /** Drop the shell's site-wide description and preview tags: `head` has the page's own. */
    replaceDescription?: boolean
  },
): Response {
  const rewritten = new HTMLRewriter()
    .on('meta[name="description"], meta[property^="og:"], meta[name^="twitter:"]', {
      element(el) {
        if (opts.replaceDescription) el.remove()
      },
    })
    .on('title', {
      element(el) {
        if (opts.title) el.setInnerContent(opts.title)
      },
    })
    .on('head', {
      element(el) {
        // A page with its own preview tags (a preprint) has its own image; the rest share the site's.
        const head =
          (opts.replaceDescription ? '' : `\n    ${siteImageTags(opts.base)}\n`) + (opts.head ?? '')
        if (head) el.append(head, { html: true })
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
    base: c.env.APP_URL,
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

/** `/<id>` or `/<id>_v<n>` to the work or the version; anything else on to the next route. */
function legacyRoot(c: Context<AppEnv>, next: Next): Response | Promise<void> {
  const legacy = legacyRootId(c.req.path)
  if (!legacy) return next()
  const split = splitVersionedId(legacy)
  return redirect(c, preprintPath(split?.id ?? legacy, split?.version), 302)
}

/**
 * `/<id>/v<n>` (or `v<n>.<m>`) at the root: the version address without `/preprint`, which reads
 * naturally next to the `/<id>` short link. Anything else on to the next route.
 */
function legacyRootVersion(c: Context<AppEnv>, next: Next): Response | Promise<void> {
  const id = legacyRootId(`/${c.req.param('id')}`)
  const segment = c.req.param('version') ?? ''
  const v = /^v/i.test(segment) ? parseVersionSegment(segment) : null
  if (!id || splitVersionedId(id) || !v) return next()
  return redirect(c, preprintPath(id, v.version, v.sub), 302)
}

/** An OSF guid, alone or with its version (`7hcjw`, `7hcjw_v2`). */
const OSF_ID = /^[a-z0-9]{5}(?:_v\d+)?$/i

/**
 * OSF's download link for a preprint or one version (`<id>/download`, `<id>_v<n>/download`,
 * also under `/preprints/psyarxiv/`): the file, when it is our own copy, else the version's page.
 * osf.io forwards its preprint links to psyarxiv.org/<path>, so these arrive at the site root.
 * The record comes through the API's edge cache. A file on osf.io is never the target, since
 * osf.io forwards back here. 302: the latest version, and its file, change.
 */
async function legacyDownload(c: Context<AppEnv>, raw: string): Promise<Response> {
  if (!OSF_ID.test(raw)) return shellOnly(c, 404)
  const split = splitVersionedId(raw.toLowerCase())
  const id = split?.id ?? raw.toLowerCase()
  const { status, data: rec } = await apiFetch<PreprintRecord>(
    c,
    `/api/v1/preprints/${encodeURIComponent(id)}`,
  )
  if (status === 404) return shellOnly(c, 404)
  // A failure: the page, which retries.
  if (!rec) return redirect(c, preprintPath(id, split?.version), 302)
  const v = rec.versions.find((x) => x.version === (split?.version ?? rec.version))
  if (!v) return redirect(c, preprintPath(rec.id), 302)
  if (rec.filesAvailable && v.fileUrl?.startsWith('/files/')) return redirect(c, v.fileUrl, 302)
  return redirect(c, preprintPath(rec.id, v.version), 302)
}

/** The old blog's pages (blog.psyarxiv.com/<slug>/) that became pages here, not news posts. */
const BLOG_PAGES: Record<string, string> = {
  'faq-frequently-asked-questions': '/about/faq',
  'about-psyarxiv': '/about',
  'psyarxiv-member-institutions': '/about#members',
  feed: '/news',
}

/**
 * Where an address of the old blog lives now. blog.psyarxiv.com forwards here as `/blog/<its
 * path>`: a post was `/<yyyy>/<mm>/<dd>/<slug>/` and is `/news/<slug>` (every post kept its
 * slug); its three pages are About pages; lists by tag, category, author or page number, the
 * feed and anything else go to News.
 */
export function blogPath(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean).slice(1)
  const slug = /^[a-z0-9-]+$/i.test(parts.at(-1) ?? '') ? parts.at(-1)!.toLowerCase() : null
  const dated = parts.length === 4 && parts.slice(0, 3).every((p) => /^\d{2,4}$/.test(p))
  if (slug && dated) return `/news/${slug}`
  if (slug && parts.length === 1) return BLOG_PAGES[slug] ?? `/news/${slug}`
  return '/news'
}

export const pages = new Hono<AppEnv>()
  .get('/', async (c) => {
    const [shell, stats, recent] = await Promise.all([
      c.env.ASSETS.fetch(new URL('/index.html', c.req.url)),
      apiJson(c, '/api/v1/stats'),
      apiJson(c, `/api/v1/preprints?${HOME_RECENT_QUERY}`),
    ])
    const preload: PreloadEntry[] = []
    if (stats) preload.push({ key: preloadKey.stats(), data: stats })
    if (recent) preload.push({ key: preloadKey.search(HOME_RECENT_QUERY), data: recent })
    return render(shell, {
      base: c.env.APP_URL,
      head: `<link rel="canonical" href="${attr(`${c.env.APP_URL}/`)}">\n`,
      preload,
    })
  })

  // Short and old addresses of the About pages.
  .get('/policies', (c) => redirect(c, '/about/policies', 301))
  .get('/faq', (c) => redirect(c, '/about/faq', 301))
  .get('/faqs', (c) => redirect(c, '/about/faq', 301))

  // The old blog, for blog.psyarxiv.com's links. A page's section (`#members`) ends the address,
  // so nothing is added after one.
  .get('/blog', (c) => redirect(c, '/news', 301))
  .get('/blog/*', (c) => {
    const to = blogPath(c.req.path)
    return to.includes('#') ? c.redirect(to, 301) : redirect(c, to, 301)
  })

  // OSF's front page, search and submit form for PsyArXiv, which psyarxiv.com used to forward to.
  .get('/preprints/psyarxiv', (c) => redirect(c, '/', 301))
  .get('/preprints/psyarxiv/', (c) => redirect(c, '/', 301))
  .get('/preprints/psyarxiv/discover', (c) => redirect(c, '/search', 301))
  .get('/preprints/psyarxiv/submit', (c) => redirect(c, '/submit', 301))
  .get('/discover', (c) => redirect(c, '/search', 301))

  // OSF's short links at the root (`/<id>`, `/<id>_v<n>`), where osf.io now forwards its preprint
  // links: on to the work or the version without a database read. 302, so a page the site adds
  // later at such a name is never stuck behind a cached redirect; the version pages carry the
  // canonical address. Any other single segment falls through to the app.
  .get('/:id', legacyRoot)
  .get('/:id/', legacyRoot)
  .get('/:id/:version', legacyRootVersion)
  .get('/:id/:version/', legacyRootVersion)

  // OSF's download links, at the root (where osf.io now forwards them) and on OSF's own path.
  .get('/:id/download', (c) => legacyDownload(c, c.req.param('id')))
  .get('/:id/download/', (c) => legacyDownload(c, c.req.param('id')))
  .get('/preprints/psyarxiv/:id/download', (c) => legacyDownload(c, c.req.param('id')))
  .get('/preprints/psyarxiv/:id/download/', (c) => legacyDownload(c, c.req.param('id')))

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
    // A failure: the app retries and shows its error page. 503, so a crawler comes back later
    // rather than indexing a page with no title, citation tags or canonical link.
    if (!rec) return shellOnly(c, 503)
    return redirect(c, preprintPath(rec.id, rec.version), 302)
  })

  // One version (or an earlier file of one, `v2.1`): its own page, canonical to itself, with
  // its own DOI and file for Scholar.
  .get('/preprint/:id/:version', async (c) => {
    const id = c.req.param('id')
    if (splitVersionedId(id)) return legacyRedirect(c, id)
    const segment = c.req.param('version') ?? ''
    const parsed = parseVersionSegment(segment)
    if (!parsed) return shellOnly(c, 404)
    const { version: n, sub: r } = parsed
    if (segment !== versionSegment(n, r)) return redirect(c, preprintPath(id, n, r), 301)

    const [shell, { status, data: rec }] = await Promise.all([
      c.env.ASSETS.fetch(new URL('/index.html', c.req.url)),
      apiFetch<PreprintRecord>(c, `/api/v1/preprints/${encodeURIComponent(id)}`),
    ])
    if (status === 404)
      return render(shell, {
        base: c.env.APP_URL,
        preload: [],
        status: 404,
      })
    // A failure, as above: the app retries, a crawler is told to come back.
    if (!rec)
      return render(shell, {
        base: c.env.APP_URL,
        preload: [],
        status: 503,
      })
    const v = rec.versions.find((x) => x.version === n)
    // No such version: the app's "version not found", with the record so it can link the latest.
    const subs = v?.subVersions ?? []
    const sub = r == null ? null : subs.find((s) => s.revision === r)
    // No such version or sub-version: the app's "not found", with the record so it can link the
    // latest.
    if (!v || (r != null && !sub))
      return render(shell, {
        base: c.env.APP_URL,
        preload: [{ key: preloadKey.preprint(id), data: rec }],
        status: 404,
      })
    // A version's last file is the version itself.
    if (sub && sub === subs.at(-1)) return redirect(c, preprintPath(id, n), 301)

    const page = {
      rec,
      // The version's own authors and affiliations, as given for it.
      shown: recordAtVersion(rec, n) ?? rec,
      version: v,
      file: sub ?? v,
      revision: r,
      base: c.env.APP_URL,
    }
    return render(shell, {
      base: c.env.APP_URL,
      title: pageTitle(versionTitle(page)),
      head: `\n    ${versionHead(page).join('\n    ')}\n`,
      replaceDescription: true,
      preload: [{ key: preloadKey.preprint(id), data: rec }],
    })
  })

  // Anything deeper under /preprint/ is not a page.
  .get('/preprint/*', (c) => shellOnly(c, 404))
