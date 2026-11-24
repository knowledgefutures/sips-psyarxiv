/**
 * A migration guide for people with scripts against OSF's API v2: where each endpoint, field,
 * filter and paging convention went. Written as tables rather than live comparisons, since OSF
 * may be unavailable while people read it.
 */
import { Link } from 'react-router'

import { CodeBlock } from '~/components/public/CodeTabs'
import { Page, PageHeader } from '~/components/ui'

function MapTable({
  caption,
  head,
  rows,
}: {
  caption: string
  head: [string, string, string?]
  rows: [string, string, string?][]
}) {
  return (
    <div className="card my-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-line bg-paper text-muted border-b text-xs">
          <tr>
            {head.filter(Boolean).map((h) => (
              <th key={h} scope="col" className="px-4 py-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0] + r[1]} className="border-line border-b align-top last:border-0">
              <td className="text-ink-soft px-4 py-2 font-mono text-xs break-all">{r[0]}</td>
              <td className="text-ink px-4 py-2 font-mono text-xs break-all">{r[1]}</td>
              {head[2] ? <td className="text-muted px-4 py-2 text-xs">{r[2] ?? ''}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function OsfGuide() {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return (
    <Page>
      <div className="max-w-4xl">
        <PageHeader
          eyebrow="API & data"
          title="Migrating from the OSF API"
          subtitle="A guide for scripts that read PsyArXiv through api.osf.io. Identifiers carry over, so most scripts need only a new base URL and simpler parsing."
        />

        <div className="prose-body">
          <h2>Summary</h2>
          <ul>
            <li>
              Base URL: <code>https://api.osf.io/v2</code> becomes <code>{origin}/api/v1</code>. No
              provider filter is needed, since this API serves only PsyArXiv.
            </li>
            <li>
              Plain JSON instead of JSON:API. Fields sit directly on each record, not under{' '}
              <code>data.attributes</code>, and contributors, subjects, and license are included
              instead of being separate relationship requests.
            </li>
            <li>
              Preprint ids are the same OSF guids. <code>https://osf.io/28j7s</code> is{' '}
              <code>{origin}/api/v1/preprints/28j7s</code>. OSF's version records (
              <code>28j7s_v2</code>) become one preprint with a <code>versions</code> list, and each
              version keeps OSF's DOI: <code>10.31234/osf.io/&lt;id&gt;</code> for older versions,{' '}
              <code>10.31234/osf.io/&lt;id&gt;_v&lt;n&gt;</code> since versioned DOIs began in 2025.
            </li>
            <li>
              Search supports Boolean operators, phrases, truncation, and field limits, in place of
              a single free-text filter.
            </li>
          </ul>

          <h2>Endpoints</h2>
        </div>
        <MapTable
          caption="OSF endpoints and their equivalents"
          head={['OSF API v2', 'PsyArXiv API v1', 'Notes']}
          rows={[
            [
              'GET /v2/preprints/?filter[provider]=psyarxiv',
              'GET /api/v1/preprints',
              'Filters and q as query parameters',
            ],
            [
              'GET /v2/preprints/{id}/',
              'GET /api/v1/preprints/{id}',
              'Includes authors, subjects, license, and versions',
            ],
            [
              'GET /v2/preprints/{id}/contributors/',
              '(included as authors)',
              'Bibliographic contributors, in order, with ORCID',
            ],
            [
              'GET /v2/preprints/{id}/versions/',
              'GET /api/v1/preprints/{id}/versions',
              'Each version with its own DOI, file link, and withdrawal state',
            ],
            [
              'GET /v2/files/{id}/versions/',
              '(fileRevisions on each version)',
              'How many file revisions OSF kept for that version; pre-2025 preprints kept earlier manuscripts here',
            ],
            [
              'GET /v2/users/{id}/',
              'GET /api/v1/authors/osf:{id}',
              'Name, affiliation, verified ORCID, employment, and education',
            ],
            [
              'GET /v2/providers/preprints/psyarxiv/taxonomies/',
              'GET /api/v1/subjects',
              'Flat list with parentId and depth',
            ],
            ['GET /v2/licenses/', 'GET /api/v1/licenses', ''],
            [
              'GET /v2/users/{id}/preprints/',
              'GET /api/v1/preprints?author=osf:{id}',
              'Author ids keep the OSF user guid',
            ],
            ['(no equivalent)', 'GET /api/v1/stats', 'Totals and time series'],
            ['(no equivalent)', 'GET /api/v1/dumps', 'Full catalog, gzipped JSON Lines by year'],
          ]}
        />

        <div className="prose-body">
          <h2>Fields</h2>
        </div>
        <MapTable
          caption="OSF preprint attributes and their equivalents"
          head={['OSF (data.attributes / relationships)', 'PsyArXiv record', 'Notes']}
          rows={[
            ['id', 'id', 'Same guid'],
            ['title', 'title', ''],
            ['description', 'abstract', ''],
            ['date_published', 'versionPostedAt', 'When this version went public'],
            ['date_published of version 1', 'firstPostedAt', 'Never moves; use it for year counts'],
            ['date_modified', 'modifiedAt', ''],
            ['date_withdrawn', 'withdrawnAt', ''],
            ['withdrawal_justification', 'withdrawalReason', 'The public reason only'],
            ['reviews_state', 'state', 'published or withdrawn; nothing unmoderated is public'],
            [
              'version, is_latest_version',
              'version',
              'Records are always the current version; older ones under versions',
            ],
            ['links.preprint_doi', 'doi', "The current version's DOI"],
            [
              'links.preprint_doi of each version',
              'versions[].doi',
              '10.31234/osf.io/<id> or …/<id>_v<n>, unchanged; new versions their own DOI, null until registered',
            ],
            ['doi', 'publicationDoi', 'DOI of the journal article, when known'],
            ['tags', 'tags', ''],
            ['subjects (nested lists)', 'subjects', 'Flat [{ id, name }]; ids unchanged'],
            ['relationships.license', 'license', '{ id, name }; ids unchanged'],
            ['has_coi, conflict_of_interest_statement', 'hasCoi, coiStatement', ''],
            ['has_data_links, data_links', 'dataStatus, dataLinks (hasData in lists)', ''],
            [
              'has_prereg_links, prereg_links',
              'preregStatus, preregLinks (hasPrereg in lists)',
              '',
            ],
            [
              'relationships.contributors (bibliographic)',
              'authors',
              '[{ id, name, orcid, orcidVerified, affiliation }], in byline order',
            ],
            [
              'users: external_identity.ORCID',
              'authors[].orcid, orcidVerified',
              'orcidVerified is true when OSF verified the iD (the author signed in with it)',
            ],
            [
              'users: employment',
              'authors[].affiliation',
              'The current institution from the OSF profile; full history on /authors/{id}',
            ],
            [
              'relationships.primary_file',
              'fileUrl, versions[].fileUrl',
              'One per version, served from PsyArXiv; osfFileUrl keeps the OSF link',
            ],
            [
              'files/{id}/versions (count)',
              'versions[].fileRevisions',
              'null while the file history is still being imported',
            ],
            [
              'relationships.node',
              'supplements',
              '{ url, status }: the linked OSF project, public, private, or deleted',
            ],
          ]}
        />

        <div className="prose-body">
          <h2>Filters and paging</h2>
        </div>
        <MapTable
          caption="OSF filters and their equivalents"
          head={['OSF', 'PsyArXiv', 'Notes']}
          rows={[
            [
              'filter[date_created][gte]=2023-01-01',
              'from=2023-01-01',
              'Also to=, year_from=, year_to=',
            ],
            ['filter[subjects]={id}', 'subject={id}', 'Includes subjects beneath it'],
            ['filter[tags]=priming', 'q=tag:priming', ''],
            [
              '(search via SHARE)',
              'q=title:"working memory" AND child*',
              'Boolean, phrases, truncation, fields',
            ],
            ['filter[reviews_state]=withdrawn', 'state=withdrawn', 'state=all for both'],
            ['page[size]=100', 'per_page=100', 'Up to 1000 with format='],
            ['links.next', 'links.next', 'Same idea; null on the last page'],
            ['meta.total', 'total', ''],
          ]}
        />

        <div className="prose-body">
          <h2>Side by side</h2>
          <p>Titles and DOIs of preprints posted since 2024, before and after:</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-muted mb-1 text-xs font-semibold">OSF API v2</p>
            <CodeBlock
              code={`import requests

url = "https://api.osf.io/v2/preprints/"
params = {
    "filter[provider]": "psyarxiv",
    "filter[date_created][gte]": "2024-01-01",
    "page[size]": 100,
}
rows = []
while url:
    r = requests.get(url, params=params).json()
    for item in r["data"]:
        a = item["attributes"]
        doi = item["links"].get("preprint_doi")
        rows.append((item["id"], a["title"], doi))
    url, params = r["links"]["next"], None`}
            />
          </div>
          <div>
            <p className="text-muted mb-1 text-xs font-semibold">PsyArXiv API v1</p>
            <CodeBlock
              code={`import requests

url = "${origin}/api/v1/preprints"
params = {
    "from": "2024-01-01",
    "per_page": 100,
}
rows = []
while url:
    r = requests.get(url, params=params).json()
    for p in r["results"]:
        rows.append((p["id"], p["title"], p["doi"]))
    nxt = r["links"]["next"]
    url, params = (f"${origin}{nxt}" if nxt else None), None`}
            />
          </div>
        </div>

        <div className="prose-body mt-8">
          <h2>Not yet available</h2>
          <ul>
            <li>
              Download and view counts. They are awaiting an export from the Center for Open
              Science.
            </li>
            <li>
              File revision counts for some versions (<code>fileRevisions: null</code>). The file
              history is still being imported from OSF.
            </li>
            <li>
              The files themselves. Imported preprints link to their files on OSF until the files
              are copied over.
            </li>
            <li>
              Write access. Submissions are made through the site; an authoring API may be added if
              there is demand.
            </li>
          </ul>
          <p>
            If your work depends on something not listed here, write to{' '}
            <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a>. The full
            reference is in the <Link to="/api">API documentation</Link>.
          </p>
        </div>
      </div>
    </Page>
  )
}
