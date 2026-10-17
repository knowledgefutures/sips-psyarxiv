/** An author: their preprints, frequent coauthors and subjects. Ids are `osf:<guid>` or uuids. */
import { Link, useParams } from 'react-router'

import { OrcidLink } from '~/components/public/bits'
import { PreprintList } from '~/components/public/PreprintList'
import { ErrorNote, Loading } from '~/components/ui'
import { formatNumber, useAuthor } from '~/lib/catalog'

export default function AuthorPage() {
  const { id = '' } = useParams()
  const { data: a, error, isLoading } = useAuthor(id)

  if (isLoading) return <Loading label="Loading author…" />
  if (error?.statusCode === 404)
    return (
      <div className="page py-24 text-center">
        <h1 className="text-2xl">Author not found</h1>
      </div>
    )
  if (error || !a)
    return (
      <div className="page py-8">
        <ErrorNote error={error} />
      </div>
    )

  return (
    <div className="page py-8">
      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          <div className="text-accent-600 mb-1 text-xs font-semibold tracking-wide uppercase">
            Author
          </div>
          <h1 className="text-3xl">
            {a.name}
            {a.orcid ? (
              <span className="ml-2 align-middle text-base">
                <OrcidLink orcid={a.orcid} name={a.name} />
              </span>
            ) : null}
          </h1>
          <p className="text-ink-soft mt-1">
            {formatNumber(a.preprintCount)} {a.preprintCount === 1 ? 'preprint' : 'preprints'} on
            PsyArXiv
            {a.orcid ? (
              <>
                {' · '}
                <a
                  className="link"
                  href={`https://orcid.org/${a.orcid}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  orcid.org/{a.orcid}
                </a>
              </>
            ) : null}
          </p>
          <h2 className="mt-8 mb-3 text-xl">Preprints</h2>
          <PreprintList filter={{ author: a.id }} emptyText="No public preprints." />
        </div>
        <aside className="space-y-4 lg:pt-16">
          {a.coauthors.length ? (
            <section className="card p-4">
              <h2 className="mb-2 font-sans text-sm font-semibold">Frequent coauthors</h2>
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
            </section>
          ) : null}
          {a.subjects.length ? (
            <section className="card p-4">
              <h2 className="mb-2 font-sans text-sm font-semibold">Subjects</h2>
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
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
