/**
 * API documentation for programmers and metascientists: endpoints, the search
 * syntax, exports, worked examples in curl / Python / R, a live "try it", and the bulk files.
 */
import { Download, ExternalLink, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { CodeBlock, CodeTabs } from '~/components/public/CodeTabs'
import { Empty, formatDate, Loading, Page, PageHeader } from '~/components/ui'
import { formatBytes, formatNumber, useDumps } from '~/lib/catalog'

const ENDPOINTS: [string, string][] = [
  [
    '/api/v1/preprints',
    'Search and list preprints, with filters, sorting, pagination, facets, and exports.',
  ],
  [
    '/api/v1/preprints/{id}',
    'One preprint with its versions (each with its DOI, file link, and file-revision count) and its linked supplements. Add ?format=ris|bibtex|csv|jsonl to export it.',
  ],
  [
    '/api/v1/preprints/{id}/versions',
    "Version history; each version has its own DOI (OSF's, unchanged), date, file link, and metadata.",
  ],
  [
    '/api/v1/preprints/{id}/versions/{n}',
    'One version: the record as of that version, with its own authors, affiliations, license, subjects, keywords, and statements. Add ?format=ris|bibtex|csv|jsonl to export it.',
  ],
  [
    '/api/v1/authors/{id}',
    'An author: affiliation, ORCID (and whether OSF verified it), employment and education, frequent coauthors, and subjects. List their work with /preprints?author={id}.',
  ],
  ['/api/v1/subjects', 'The subject taxonomy (three levels) with counts.'],
  ['/api/v1/licenses', 'Licenses with counts.'],
  [
    '/api/v1/stats',
    'Catalog totals; new preprints by month; by year, the open data and preregistration statements, journal articles, licenses, and subjects.',
  ],
  ['/api/v1/dumps', 'Bulk files: the full catalog as gzipped JSON Lines, one file per year.'],
  [
    '/api/v1/openapi.json',
    'OpenAPI 3.1 description, for generating clients or loading into Postman.',
  ],
]

const PARAMS: [string, string][] = [
  ['q', 'Search query (syntax below).'],
  ['subject', 'Subject id; repeat or comma-separate for several. Includes subjects beneath it.'],
  ['license', 'License id(s).'],
  ['year_from, year_to', 'First-posted year range, inclusive.'],
  ['from, to', 'First-posted date range, YYYY-MM-DD, inclusive.'],
  ['has_data, has_prereg', 'true to keep only preprints with open data or a preregistration.'],
  ['author', 'Author: an id from /authors (osf:ph9rr), an ORCID iD, or an OSF user id.'],
  ['language', 'ISO 639-1 code, e.g. de.'],
  ['state', 'published (default), withdrawn, or all.'],
  ['sort', 'relevance (default with q), newest (default without), oldest, title.'],
  [
    'page, per_page',
    'Pagination. per_page up to 100 for JSON, up to 1000 with format=, or 0 for the total and facets alone. Pages stop at 10,000 results; for everything, use the bulk files.',
  ],
  ['facets', 'true to include counts by year, subject, license, data, and preregistration.'],
  ['format', 'json (default), ris, bibtex, csv, or jsonl.'],
]

function TryIt({ origin }: { origin: string }) {
  const [path, setPath] = useState('/api/v1/preprints?q=title:replication AND priming&per_page=2')
  const [out, setOut] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (!path.startsWith('/api/v1/')) {
      setStatus('Paths start with /api/v1/')
      return
    }
    setBusy(true)
    const t = performance.now()
    try {
      const res = await fetch(path)
      const text = await res.text()
      setStatus(`${res.status} ${res.statusText} · ${Math.round(performance.now() - t)} ms`)
      try {
        setOut(JSON.stringify(JSON.parse(text), null, 2).slice(0, 20000))
      } catch {
        setOut(text.slice(0, 20000))
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Request failed')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="try-path" className="sr-only">
          Request path
        </label>
        <div className="border-line bg-surface focus-within:border-brand-400 flex flex-1 items-center rounded-[var(--radius-button)] border">
          <span className="text-muted pl-3 font-mono text-xs">GET {origin}</span>
          <input
            id="try-path"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            spellCheck={false}
            className="w-full min-w-0 bg-transparent px-1 py-2 font-mono text-sm focus:outline-none"
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Play className="h-4 w-4" aria-hidden="true" /> {busy ? 'Running…' : 'Send'}
        </button>
      </form>
      {status ? (
        <p className="text-muted mt-2 text-xs" aria-live="polite">
          {status}
        </p>
      ) : null}
      {out ? (
        <pre className="bg-brand-900 text-brand-50 mt-2 max-h-96 overflow-auto rounded-lg p-3 text-xs">
          <code>{out}</code>
        </pre>
      ) : null}
    </div>
  )
}

function Bulk() {
  const { data, isLoading } = useDumps()
  if (isLoading) return <Loading label="Loading bulk files" variant="inline" />
  if (!data?.length)
    return (
      <Empty title="Bulk files are being prepared">
        Until they are published, page through /api/v1/preprints or export up to 1,000 records per
        request.
      </Empty>
    )
  const total = data.reduce((n, d) => n + d.records, 0)
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Bulk download files</caption>
        <thead className="border-line bg-paper text-muted border-b text-xs">
          <tr>
            <th scope="col" className="px-4 py-2">
              File
            </th>
            <th scope="col" className="px-4 py-2 text-right">
              Preprints
            </th>
            <th scope="col" className="px-4 py-2 text-right">
              Size
            </th>
            <th scope="col" className="px-4 py-2">
              Built
            </th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.name} className="border-line border-b last:border-0">
              <td className="px-4 py-2">
                <a
                  href={d.url}
                  className="link inline-flex items-center gap-1 font-mono text-xs"
                  download
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> {d.name}
                </a>
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{formatNumber(d.records)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatBytes(d.size)}</td>
              <td className="text-muted px-4 py-2">{formatDate(d.builtAt)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-line text-muted border-t text-xs">
            <td className="px-4 py-2">All years</td>
            <td className="px-4 py-2 text-right tabular-nums">{formatNumber(total)}</td>
            <td colSpan={2} aria-label="No figures" />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export default function ApiDocs() {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  const curl = `# Preprints with "working memory" in the title and open data, newest first
curl "${origin}/api/v1/preprints?q=title:%22working%20memory%22&has_data=true&sort=newest&per_page=5"

# One preprint, and its citation as RIS
curl "${origin}/api/v1/preprints/28j7s"
curl -o 28j7s.ris "${origin}/api/v1/preprints/28j7s?format=ris"

# A systematic-review search exported as CSV (up to 1,000 rows per request)
curl -o results.csv "${origin}/api/v1/preprints?q=(anxiety%20OR%20worry)%20AND%20sleep&format=csv&per_page=1000"`

  const python = `import requests
import pandas as pd

BASE = "${origin}/api/v1"

# Preprints with open data first posted since 2023, into a DataFrame.
rows, page = [], 1
while True:
    r = requests.get(f"{BASE}/preprints", params={
        "has_data": "true", "from": "2023-01-01",
        "sort": "oldest", "per_page": 100, "page": page,
    })
    r.raise_for_status()
    data = r.json()
    rows += data["results"]
    if not data["links"]["next"]:
        break
    page += 1

df = pd.json_normalize(rows)
print(len(df), "preprints")
print(df[["id", "title", "firstPostedAt", "doi"]].head())`

  const r = `library(httr2)
library(dplyr)

base <- "${origin}/api/v1"

# Count preprints per year for a search, using the facets.
resp <- request(base) |>
  req_url_path_append("preprints") |>
  req_url_query(q = 'replicat* AND (priming OR "ego depletion")',
                facets = "true", per_page = 1) |>
  req_perform() |>
  resp_body_json(simplifyVector = TRUE)

resp$total
as_tibble(resp$facets$years)

# Or read one year from the bulk files.
tmp <- tempfile(fileext = ".jsonl.gz")
download.file(paste0(base, "/dumps/psyarxiv-2024.jsonl.gz"), tmp, mode = "wb")
df <- jsonlite::stream_in(gzfile(tmp))`

  return (
    <Page>
      <PageHeader
        title="The PsyArXiv API"
        subtitle="Read access to the full catalog. No key or registration is required, and requests are accepted from any origin. The site itself uses the same endpoints."
        actions={
          <>
            <a href="/api/v1/openapi.json" className="btn btn-secondary">
              OpenAPI <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <Link to="/api/osf" className="btn btn-secondary">
              Migrating from the OSF API
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-20 space-y-1 text-sm">
            {[
              ['start', 'Quick start'],
              ['endpoints', 'Endpoints'],
              ['search', 'Searching'],
              ['params', 'Parameters'],
              ['responses', 'Responses and paging'],
              ['exports', 'Exports'],
              ['examples', 'Examples'],
              ['try', 'Try it'],
              ['bulk', 'Bulk downloads'],
              ['policy', 'Stability and citing'],
            ].map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-ink-soft hover:text-brand-700">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="prose-body max-w-3xl min-w-0 [&_h2]:scroll-mt-20">
          <h2 id="start">Quick start</h2>
          <p>
            The base URL is <code>{origin}/api/v1</code>. All endpoints are GET requests that return
            JSON. There is no authentication and CORS is open, so the API can be called from a
            script, a notebook, or a browser page.
          </p>
          <CodeBlock code={`curl "${origin}/api/v1/preprints?q=priming&per_page=3"`} />

          <h2 id="endpoints">Endpoints</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">API endpoints</caption>
              <tbody>
                {ENDPOINTS.map(([p, d]) => (
                  <tr key={p} className="border-line border-b align-top last:border-0">
                    <th
                      scope="row"
                      className="text-ink px-4 py-2.5 font-mono text-xs font-medium whitespace-nowrap"
                    >
                      {p.includes('{') ? (
                        p
                      ) : (
                        <a href={p} className="text-brand-700 hover:underline">
                          {p}
                        </a>
                      )}
                    </th>
                    <td className="text-ink-soft px-4 py-2.5">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Ids are stable. Preprints that came from OSF keep their OSF guid (for example{' '}
            <code>28j7s</code>), so scripts keyed on OSF ids keep working. Author ids from OSF look
            like <code>osf:kp6rt</code>.
          </p>

          <h2 id="search">Searching</h2>
          <p>
            <code>q</code> takes the same syntax as the search page. Words are combined with AND
            unless another operator is given. The full reference, with examples for systematic
            reviews, is on the <Link to="/help/search">search syntax</Link> page.
          </p>
          <ul>
            <li>
              <code>"working memory"</code> for an exact phrase; <code>memor*</code> for truncation
              (there is no automatic stemming)
            </li>
            <li>
              <code>anxiety OR depression</code>, <code>anxiety NOT depression</code> or{' '}
              <code>anxiety -depression</code>, and <code>( … )</code> to group
            </li>
            <li>
              Fields: <code>title:</code> <code>abstract:</code> <code>author:</code>{' '}
              <code>tag:</code> <code>subject:</code> (the abbreviations <code>ti:</code>{' '}
              <code>ab:</code> <code>au:</code> <code>kw:</code> <code>su:</code> also work)
            </li>
          </ul>
          <p>
            Each response includes <code>interpreted</code>, the query as the search engine read it.
            A malformed query returns <code>400</code> with an explanation in <code>error</code>.
          </p>

          <h2 id="params">Parameters for /preprints</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Query parameters</caption>
              <tbody>
                {PARAMS.map(([p, d]) => (
                  <tr key={p} className="border-line border-b align-top last:border-0">
                    <th
                      scope="row"
                      className="text-ink px-4 py-2 font-mono text-xs font-medium whitespace-nowrap"
                    >
                      {p}
                    </th>
                    <td className="text-ink-soft px-4 py-2">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Dates: <code>firstPostedAt</code> is when version 1 went public and never changes;{' '}
            <code>versionPostedAt</code> is when the current version went public. Year and date
            filters use the first, so a 2024 paper revised in 2026 still counts as 2024.
          </p>

          <h2 id="responses">Responses and paging</h2>
          <CodeBlock
            code={`{
  "total": 54,
  "page": 1,
  "perPage": 20,
  "interpreted": "title : \\"working memory\\" AND \\"child\\"*",
  "results": [
    {
      "id": "28j7s",
      "title": "…",
      "abstract": "…",
      "snippet": "… <mark>working memory</mark> …",
      "state": "published",
      "version": 1,
      "doi": "10.31234/osf.io/28j7s",
      "publicationDoi": null,
      "firstPostedAt": "2024-08-23 17:00:34",
      "versionPostedAt": "2024-08-23 17:00:34",
      "license": { "id": "…", "name": "CC BY 4.0" },
      "authors": [
        {
          "id": "osf:kp6rt",
          "name": "Keisuke Fukuda",
          "orcid": "0000-0000-0000-0000",
          "orcidVerified": true,
          "affiliation": "University of Toronto"
        }
      ],
      "authorCount": 4,
      "subjects": [{ "id": "…", "name": "Memory" }],
      "tags": [],
      "hasData": true,
      "hasPrereg": false,
      "language": "en",
      "url": "/preprint/28j7s"
    }
  ],
  "links": { "self": "…", "first": "…", "last": "…", "next": "…?page=2", "prev": null }
}`}
          />
          <p>
            Follow <code>links.next</code> until it is <code>null</code>. Timestamps are UTC.
            Responses are served from an edge cache: lists are at most a minute behind, single
            records at most five minutes, so a newly accepted preprint may take that long to appear.
          </p>
          <p>
            A single record (<code>/api/v1/preprints/{'{id}'}</code>) adds the full version history
            and the linked supplements: <code>supplements</code> is the OSF project an imported
            preprint linked, and <code>supplementLinks</code> the links authors give on this site,
            each labeled Appendix, Tables, Figures or media, or Other (each version has its own):
          </p>
          <CodeBlock
            code={`{
  "id": "pr4u6",
  "version": 7,
  "firstPostedAt": "2020-07-06 04:51:36",
  "versionPostedAt": "2026-05-30 10:40:45",
  "versions": [
    {
      "version": 7,
      "doi": "10.31234/osf.io/pr4u6_v7",
      "postedAt": "2026-05-30 10:40:45",
      "state": "published",
      "fileUrl": "/preprint/pr4u6/v7.pdf",
      "fileName": "manuscript.pdf",
      "contentType": "application/pdf",
      "osfFileUrl": "https://osf.io/preprints/psyarxiv/pr4u6_v7/download",
      "fileRevisions": 1,
      "viewUrl": "/preprint/pr4u6/v7.pdf",
      "subVersions": [],
      "withdrawalReason": null,
      "abstract": "…",
      "metadata": {
        "authors": [{ "id": "osf:ph9rr", "name": "…", "affiliation": null, "affiliationRor": null, … }],
        "authorCount": 3,
        "license": { "id": "…", "name": "CC BY 4.0" },
        "subjects": [{ "id": "…", "name": "Memory" }],
        "tags": [],
        "language": "en",
        "hasData": true,
        "hasPrereg": false,
        "dataStatus": "available",
        "dataLinks": ["…"],
        "supplementLinks": [{ "label": "Appendix", "url": "https://…" }],
        …
      }
    },
    …
  ],
  "supplements": { "url": "https://osf.io/e57y4/", "status": "public" },
  "supplementLinks": [{ "label": "Appendix", "url": "https://…" }]
}`}
          />
          <p>
            <code>fileUrl</code> is PsyArXiv&apos;s copy of the file, relative to this site (a PDF
            is at its version&apos;s page address plus <code>.pdf</code>); <code>osfFileUrl</code>{' '}
            is the OSF link it was copied from. A few files OSF would not release have no{' '}
            <code>fileUrl</code>. <code>viewUrl</code> is set for files a browser shows directly
            (PDF and plain text). A withdrawn version has no file links. <code>fileRevisions</code>{' '}
            counts the revisions OSF kept of that version&apos;s file (pre-2025 preprints kept
            earlier manuscripts this way). When there is more than one, <code>subVersions</code>{' '}
            lists them oldest first as 1.1, 1.2, and so on, each with its date, size, and the same
            file fields. <code>supplements.status</code> is <code>public</code>,{' '}
            <code>private</code> (the OSF project is not open), or <code>deleted</code>.
          </p>
          <p>
            Each version keeps its own metadata as it was posted: <code>metadata</code> has that
            version&apos;s authors (with the affiliations given for it), license, subjects,
            keywords, language, and statements. A record&apos;s own fields are its latest
            version&apos;s, and so are search, filters, and facets. A version imported from OSF
            without a record of its own has <code>metadata: null</code>; the preprint&apos;s fields
            are all there is for it.{' '}
            <code>
              /api/v1/preprints/{'{id}'}/versions/{'{n}'}
            </code>{' '}
            gives the whole record as of one version, and exports it with <code>format=</code>. The
            bulk files carry each preprint&apos;s versions the same way.
          </p>

          <h2 id="exports">Exports</h2>
          <p>
            Add <code>format=ris</code>, <code>bibtex</code>, <code>csv</code>, or{' '}
            <code>jsonl</code> to any search or record to get a file instead of JSON, with up to
            1,000 records per request. RIS imports into EndNote, Zotero, Covidence, and Rayyan; CSV
            opens in Excel (UTF-8 with a byte-order mark) and R. The search page's Export menu uses
            the same links.
          </p>

          <h2 id="examples">Examples</h2>
          <CodeTabs
            samples={[
              { label: 'curl', code: curl },
              { label: 'Python', code: python },
              { label: 'R', code: r },
            ]}
          />

          <h2 id="try">Try it</h2>
          <p>Edit the path and send it. Requests go to this site.</p>
          <div>
            <TryIt origin={origin} />
          </div>

          <h2 id="bulk">Bulk downloads</h2>
          <p>
            For the full catalog, download the yearly files: gzipped JSON Lines, one preprint per
            line, the same record shape as the API. Files are grouped by the year a preprint was
            first posted and include withdrawn records (with <code>state: "withdrawn"</code>).
          </p>
          <div>
            <Bulk />
          </div>

          <h2 id="policy">Stability and citing</h2>
          <ul>
            <li>
              <strong>Versioned.</strong> v1 changes only by addition: new fields and endpoints may
              appear, existing ones keep their meaning. A breaking change would be v2, announced on
              the blog first.
            </li>
            <li>
              <strong>Fair use.</strong> There is currently no key and no hard rate limit. For large
              jobs, use the bulk files rather than paging through the API.
            </li>
            <li>
              <strong>Licensing.</strong> Metadata is free to reuse. Each preprint carries its own
              license, shown in <code>license</code>.
            </li>
            <li>
              <strong>Citing the data.</strong> Cite individual preprints by their version DOI. For
              a dataset drawn from the catalog, cite PsyArXiv with the date you retrieved it and the
              query or bulk files you used.
            </li>
          </ul>
        </div>
      </div>
    </Page>
  )
}
