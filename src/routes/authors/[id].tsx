/**
 * An author: who they are (affiliation, ORCID — marked verified when OSF confirmed it — and the
 * employment and education on their OSF profile), then their preprints, frequent coauthors and
 * subjects. Ids are `osf:<guid>` for authors from OSF, uuids for authors of new submissions.
 */
import { ExternalLink } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { OrcidBadge, SideCard } from '~/components/public/bits'
import { PreprintList } from '~/components/public/PreprintList'
import { PageLoading, StatusPage } from '~/components/public/states'
import { Page } from '~/components/ui'
import { formatNumber, useAuthor, type ProfileEntry } from '~/lib/catalog'
import { useDocumentTitle } from '~/lib/title'

function years(e: ProfileEntry): string {
  const start = e.startYear ? String(e.startYear) : ''
  const end = e.ongoing ? 'present' : e.endYear ? String(e.endYear) : ''
  if (start && end) return `${start}–${end}`
  return start || end
}

/** Ongoing entries first, then the most recent. */
function ordered(list: ProfileEntry[]): ProfileEntry[] {
  return [...list]
    .filter((e) => e.institution)
    .sort(
      (a, b) =>
        Number(!!b.ongoing) - Number(!!a.ongoing) ||
        Number(b.endYear ?? 0) - Number(a.endYear ?? 0) ||
        Number(b.startYear ?? 0) - Number(a.startYear ?? 0),
    )
}

function History({
  title,
  entries,
  field,
}: {
  title: string
  entries: ProfileEntry[]
  field: 'title' | 'degree'
}) {
  const list = ordered(entries)
  if (!list.length) return null
  return (
    <SideCard title={title}>
      <ul className="space-y-2 text-sm">
        {list.map((e, i) => (
          <li key={`${e.institution}-${i}`}>
            <div className="text-ink font-medium">{e.institution}</div>
            <div className="text-muted text-xs">
              {[e[field], e.department, years(e)].filter(Boolean).join(' · ')}
            </div>
          </li>
        ))}
      </ul>
    </SideCard>
  )
}

export default function AuthorPage() {
  const { id = '' } = useParams()
  const { data: a, error, isLoading } = useAuthor(id)
  useDocumentTitle(a?.name)

  if (isLoading) return <PageLoading label="Loading author" />
  if (error?.statusCode === 404)
    return (
      <StatusPage
        title="Author not found"
        actions={
          <Link to="/search" className="btn btn-primary">
            Search preprints
          </Link>
        }
      >
        <p>
          No author has this identifier. Author pages are linked from the author list of a preprint.
        </p>
      </StatusPage>
    )
  if (error || !a) return <StatusPage title="This author could not be loaded" error={error} />

  const hasProfile = ordered(a.employment).length > 0 || ordered(a.education).length > 0

  return (
    <Page>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          <div className="text-accent-600 mb-1 text-xs font-semibold tracking-wide uppercase">
            Author
          </div>
          <h1 className="text-3xl">{a.name}</h1>
          {a.affiliation ? <p className="text-ink-soft mt-1 text-lg">{a.affiliation}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-ink-soft">
              {formatNumber(a.preprintCount)} {a.preprintCount === 1 ? 'preprint' : 'preprints'} on
              PsyArXiv
            </span>
            {a.orcid ? <OrcidBadge orcid={a.orcid} verified={a.orcidVerified} /> : null}
            {a.osfProfileUrl ? (
              <a
                href={a.osfProfileUrl}
                target="_blank"
                rel="noreferrer"
                className="link inline-flex items-center gap-1"
              >
                OSF profile <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
          </div>
          <h2 className="mt-8 mb-3 text-xl">Preprints</h2>
          <PreprintList filter={{ author: a.id }} emptyText="No public preprints." />
        </div>
        <aside className="space-y-4 lg:pt-16">
          <History title="Employment" entries={a.employment} field="title" />
          <History title="Education" entries={a.education} field="degree" />
          {!hasProfile && a.osfProfileUrl ? (
            <p className="text-muted text-xs">
              This author's OSF profile lists no employment or education.
            </p>
          ) : null}
          {a.coauthors.length ? (
            <SideCard title="Frequent coauthors">
              <ul className="space-y-1 text-sm">
                {a.coauthors.map((c) => (
                  <li key={c.id} className="flex justify-between gap-2">
                    <Link
                      to={`/authors/${encodeURIComponent(c.id)}`}
                      className="text-ink hover:text-brand-700 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <span className="text-muted text-xs tabular-nums">{c.count}</span>
                  </li>
                ))}
              </ul>
            </SideCard>
          ) : null}
          {a.subjects.length ? (
            <SideCard title="Subjects">
              <ul className="flex flex-wrap gap-1.5">
                {a.subjects.map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`/subjects/${s.id}`}
                      className="badge border-brand-100 bg-brand-50 text-brand-700"
                    >
                      {s.name} <span className="text-muted">{s.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </SideCard>
          ) : null}
        </aside>
      </div>
    </Page>
  )
}
