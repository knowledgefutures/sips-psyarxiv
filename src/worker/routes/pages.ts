/**
 * Public pages that need the server:
 *
 *  - `/` and `/preprint/:id` carry their API data inline (src/shared/preload.ts), so the
 *    entry pages render without a second round trip. The data comes from the public API's
 *    own handlers, through its edge cache, so it is byte-for-byte what `/api/v1` serves and
 *    warms the same cache entries.
 *  - Preprint pages also carry citation metadata (Google Scholar reads the server's HTML, not
 *    the SPA's — crum I1).
 *  - robots.txt.
 *
 * Everything else is the static SPA; only paths in wrangler.jsonc `run_worker_first` get here.
 */
import { Hono, type Context } from 'hono'

import { documentKind } from '~/shared/documents'
import {
  HOME_RECENT_QUERY,
  PRELOAD_ELEMENT_ID,
  preloadKey,
  serialisePreload,
  type PreloadEntry,
} from '~/shared/preload'

import type { PreprintRecord } from '../catalog/search'
import type { AppEnv } from '../env'
import { v1 } from './v1'

/** The public API on its real path, so internal requests share its cache keys. */
const api = new Hono<AppEnv>().route('/api/v1', v1)

async function apiJson<T>(c: Context<AppEnv>, path: string): Promise<T | null> {
  try {
    const res = await api.request(path, { method: 'GET' }, c.env, c.executionCtx)
    return res.ok ? ((await res.json()) as T) : null
  } catch (err) {
    console.error('[pages] inline data failed', path, err)
    return null
  }
}

function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/**
 * The shell with extra head content and inline data. The HTML is never cached by browsers or
 * the edge (it must not outlive the deploy whose assets it names); the data inside it is
 * already edge-cached.
 */
function render(
  shell: Response,
  opts: { title?: string; head?: string; preload: PreloadEntry[] },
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
  const out = new Response(rewritten.body, rewritten)
  out.headers.delete('ETag')
  out.headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
  return out
}

export const pages = new Hono<AppEnv>()
  .get('/robots.txt', (c) =>
    c.text(
      c.env.INDEXING === 'on'
        ? `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /moderation\nDisallow: /admin\n`
        : // The prototype must not compete with OSF, which is still where PsyArXiv lives.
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

  .get('/preprint/:id', async (c) => {
    const id = c.req.param('id')
    const [shell, rec] = await Promise.all([
      c.env.ASSETS.fetch(new URL('/index.html', c.req.url)),
      apiJson<PreprintRecord>(c, `/api/v1/preprints/${encodeURIComponent(id)}`),
    ])
    if (!rec) return render(shell, { preload: [] })

    const base = c.env.APP_URL
    // Scholar's full-text link: the current version's file, when it is a PDF.
    const current = rec.versions.find((v) => v.version === rec.version)
    const pdf =
      rec.state === 'published' &&
      rec.fileUrl &&
      documentKind(current?.contentType, current?.fileName) === 'pdf'
        ? rec.fileUrl
        : null
    const meta: [string, string][] = [
      ['citation_title', rec.title],
      ...rec.authors.map((a): [string, string] => ['citation_author', a.name]),
      ['citation_publication_date', (rec.firstPostedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_online_date', (rec.versionPostedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_publisher', 'PsyArXiv'],
      ['citation_technical_report_institution', 'PsyArXiv'],
      ['citation_abstract_html_url', `${base}/preprint/${rec.id}`],
      ...(rec.doi ? [['citation_doi', rec.doi] as [string, string]] : []),
      ...(pdf
        ? [['citation_pdf_url', pdf.startsWith('/') ? base + pdf : pdf] as [string, string]]
        : []),
      ['dc.title', rec.title],
      ['dc.type', 'Preprint'],
      ['og:title', rec.title],
      ['og:type', 'article'],
      ['og:url', `${base}/preprint/${rec.id}`],
      ['og:site_name', 'PsyArXiv'],
      ['og:description', (rec.abstract ?? '').slice(0, 300)],
      ['twitter:card', 'summary'],
    ]
    const tags = meta
      .filter(([, v]) => v)
      .map(([k, v]) =>
        k.startsWith('og:')
          ? `<meta property="${k}" content="${attr(v)}">`
          : `<meta name="${k}" content="${attr(v)}">`,
      )
      .join('\n    ')

    return render(shell, {
      title: `${rec.title} | PsyArXiv`,
      head: `\n    ${tags}\n    <link rel="canonical" href="${attr(`${base}/preprint/${rec.id}`)}">\n`,
      preload: [{ key: preloadKey.preprint(id), data: rec }],
    })
  })
