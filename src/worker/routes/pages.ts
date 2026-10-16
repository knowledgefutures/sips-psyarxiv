/**
 * Public pages that need the server: citation metadata in the shell of every preprint page
 * (Google Scholar reads the server's HTML, not the SPA's — crum I1), and robots.txt.
 *
 * Everything else is the static SPA; only paths in wrangler.jsonc `run_worker_first` get here.
 */
import { Hono } from 'hono'

import { getPreprint } from '../catalog/search'
import type { AppEnv } from '../env'

function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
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

  .get('/preprint/:id', async (c) => {
    const shell = await c.env.ASSETS.fetch(new URL('/index.html', c.req.url))
    const rec = await getPreprint(c.env, c.req.param('id')).catch(() => null)
    if (!rec) return shell

    const base = c.env.APP_URL
    const meta: [string, string][] = [
      ['citation_title', rec.title],
      ...rec.authors.map((a): [string, string] => ['citation_author', a.name]),
      ['citation_publication_date', (rec.firstPostedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_online_date', (rec.versionPostedAt ?? '').slice(0, 10).replace(/-/g, '/')],
      ['citation_publisher', 'PsyArXiv'],
      ['citation_technical_report_institution', 'PsyArXiv'],
      ['citation_abstract_html_url', `${base}/preprint/${rec.id}`],
      ...(rec.doi ? [['citation_doi', rec.doi] as [string, string]] : []),
      ...(rec.state === 'published' && rec.fileUrl
        ? [
            [
              'citation_pdf_url',
              rec.fileUrl.startsWith('/') ? base + rec.fileUrl : rec.fileUrl,
            ] as [string, string],
          ]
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

    return new HTMLRewriter()
      .on('title', {
        element(el) {
          el.setInnerContent(`${rec.title} — PsyArXiv`)
        },
      })
      .on('head', {
        element(el) {
          el.append(
            `\n    ${tags}\n    <link rel="canonical" href="${attr(`${base}/preprint/${rec.id}`)}">\n`,
            {
              html: true,
            },
          )
        },
      })
      .transform(shell)
  })
