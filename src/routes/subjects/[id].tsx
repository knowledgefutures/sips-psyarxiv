/** One subject: where it sits in the taxonomy, its children, and its preprints (descendants included). */
import { ChevronRight } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { MoreLink } from '~/components/public/bits'
import { PreprintList } from '~/components/public/PreprintList'
import { PageLoading, StatusPage } from '~/components/public/states'
import { Page } from '~/components/ui'
import { formatNumber, useSubjects } from '~/lib/catalog'

export default function SubjectPage() {
  const { id = '' } = useParams()
  const { data, error, isLoading } = useSubjects()
  if (isLoading) return <PageLoading label="Loading subject" />
  if (error || !data) return <StatusPage title="Subjects couldn't be loaded" error={error} />
  const subject = data.find((s) => s.id === id)
  if (!subject)
    return (
      <StatusPage
        title="Subject not found"
        actions={
          <Link to="/subjects" className="btn btn-primary">
            All subjects
          </Link>
        }
      >
        <p>The taxonomy may have changed since this link was made.</p>
      </StatusPage>
    )
  const byId = new Map(data.map((s) => [s.id, s]))
  const trail = []
  for (let s = byId.get(subject.parentId ?? ''); s; s = byId.get(s.parentId ?? '')) trail.unshift(s)
  const children = data.filter((s) => s.parentId === id).sort((a, b) => b.count - a.count)

  return (
    <Page>
      <nav
        aria-label="Breadcrumb"
        className="text-muted mb-2 flex flex-wrap items-center gap-1 text-sm"
      >
        <Link to="/subjects" className="hover:text-brand-700">
          Subjects
        </Link>
        {trail.map((t) => (
          <span key={t.id} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <Link to={`/subjects/${t.id}`} className="hover:text-brand-700">
              {t.name}
            </Link>
          </span>
        ))}
      </nav>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">{subject.name}</h1>
          <p className="text-ink-soft mt-1">{formatNumber(subject.count)} published preprints</p>
        </div>
        <MoreLink to={`/search?subject=${id}`}>Search within this subject</MoreLink>
      </div>
      {children.length ? (
        <ul className="mb-8 flex flex-wrap gap-2">
          {children.map((c) => (
            <li key={c.id}>
              <Link
                to={`/subjects/${c.id}`}
                className="badge border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-300"
              >
                {c.name} <span className="text-muted">{formatNumber(c.count)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <PreprintList
        filter={{ subject: id }}
        emptyText="No published preprints in this subject yet."
      />
    </Page>
  )
}
