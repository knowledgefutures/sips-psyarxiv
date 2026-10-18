/** The subject taxonomy, three levels, with counts of published preprints. */
import { Link } from 'react-router'

import { PageLoading, StatusPage } from '~/components/public/states'
import { Page, PageHeader } from '~/components/ui'
import { formatNumber, useSubjects, type SubjectNode } from '~/lib/catalog'

function buildTree(list: SubjectNode[]) {
  const children = new Map<string | null, SubjectNode[]>()
  for (const s of list) {
    const arr = children.get(s.parentId) ?? []
    arr.push(s)
    children.set(s.parentId, arr)
  }
  for (const arr of children.values()) arr.sort((a, b) => a.name.localeCompare(b.name))
  return children
}

export default function SubjectsPage() {
  const { data, error, isLoading } = useSubjects()
  if (isLoading) return <PageLoading label="Loading subjects" variant="block" />
  if (error || !data) return <StatusPage title="Subjects couldn't be loaded" error={error} />
  const tree = buildTree(data.filter((s) => s.active || s.count > 0))
  const roots = tree.get(null) ?? []

  return (
    <Page>
      <PageHeader
        title="Subjects"
        subtitle={`${roots.length} areas of psychological science, ${data.length} subjects in all. Counts are published preprints, including everything filed under a subject's children.`}
      />
      <div className="columns-1 gap-6 md:columns-2 xl:columns-3">
        {roots.map((r) => {
          const kids = tree.get(r.id) ?? []
          return (
            <section key={r.id} className="card mb-6 break-inside-avoid p-5">
              <h2 className="flex items-baseline justify-between gap-2 text-lg">
                <Link to={`/subjects/${r.id}`} className="text-ink hover:text-brand-700">
                  {r.name}
                </Link>
                <span className="text-muted font-sans text-xs font-normal tabular-nums">
                  {formatNumber(r.count)}
                </span>
              </h2>
              {kids.length ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {kids.map((k) => (
                    <li key={k.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <Link
                          to={`/subjects/${k.id}`}
                          className="text-ink-soft hover:text-brand-700 hover:underline"
                        >
                          {k.name}
                        </Link>
                        <span className="text-muted text-xs tabular-nums">
                          {formatNumber(k.count)}
                        </span>
                      </div>
                      {(tree.get(k.id) ?? []).length ? (
                        <ul className="border-line mt-1 mb-1 ml-3 space-y-0.5 border-l pl-3 text-xs">
                          {(tree.get(k.id) ?? []).map((g) => (
                            <li key={g.id} className="flex items-baseline justify-between gap-2">
                              <Link
                                to={`/subjects/${g.id}`}
                                className="text-muted hover:text-brand-700 hover:underline"
                              >
                                {g.name}
                              </Link>
                              <span className="text-muted tabular-nums">
                                {formatNumber(g.count)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          )
        })}
      </div>
    </Page>
  )
}
