/**
 * A preprint: metadata, versions (each with its own DOI — crum V1), file, citation and sharing.
 * A withdrawn preprint is a tombstone: title, authors, date and the public reason, no file.
 * Moderators get a link to its history; its submitter gets "new version" and "request
 * withdrawal".
 */
import { Code2, Download, ExternalLink, FilePlus2, ShieldAlert, Undo2 } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router'

import { AuthorLinks, DataBadge, MetaRow, PreregBadge } from '~/components/public/bits'
import { CiteBox, ShareLinks } from '~/components/public/CiteShare'
import { ErrorNote, formatDate, Loading } from '~/components/ui'
import { doiUrl, usePreprint, type PreprintRecord } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'

function LinkList({
  title,
  status,
  links,
}: {
  title: string
  status: string | null
  links: string[]
}) {
  const urls = links.filter((l) => typeof l === 'string' && /^https?:\/\//.test(l))
  if (!urls.length && status !== 'no' && status !== 'not_applicable') return null
  return (
    <div>
      <h3 className="text-ink font-sans text-sm font-semibold">{title}</h3>
      {urls.length ? (
        <ul className="mt-1 space-y-1 text-sm">
          {urls.map((l) => (
            <li key={l}>
              <a
                href={l}
                target="_blank"
                rel="noreferrer"
                className="link inline-flex items-center gap-1 break-all"
              >
                {l} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted mt-1 text-sm">
          {status === 'no' ? 'Authors report none.' : 'Not applicable, per the authors.'}
        </p>
      )}
    </div>
  )
}

function Versions({ p }: { p: PreprintRecord }) {
  return (
    <section aria-labelledby="versions" className="card p-4">
      <h2 id="versions" className="mb-2 font-sans text-sm font-semibold">
        Versions
      </h2>
      <ol className="space-y-2">
        {p.versions.map((v) => (
          <li key={v.version} className="text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">
                Version {v.version}
                {v.version === p.version ? (
                  <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-1.5">
                    Current
                  </span>
                ) : null}
                {v.state === 'withdrawn' ? (
                  <span className="text-accent-700 ml-1.5 text-xs">withdrawn</span>
                ) : null}
              </span>
              <span className="text-muted text-xs">{formatDate(v.postedAt)}</span>
            </div>
            {v.doi ? (
              <a
                href={doiUrl(v.doi)}
                className="link text-xs break-all"
                target="_blank"
                rel="noreferrer"
              >
                {v.doi}
              </a>
            ) : null}
          </li>
        ))}
      </ol>
      {p.source === 'osf' && p.versions.length === 1 && p.version > 1 ? (
        <p className="text-muted mt-2 text-xs">
          Earlier versions arrive with the full migration from OSF.
        </p>
      ) : null}
    </section>
  )
}

function Tombstone({ p }: { p: PreprintRecord }) {
  return (
    <div className="page max-w-3xl py-10">
      <div className="card border-accent-400 p-6">
        <div className="text-accent-700 flex items-center gap-2 text-sm font-semibold">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" /> This preprint has been withdrawn
        </div>
        <h1 className="mt-3 text-2xl">{p.title}</h1>
        <p className="text-ink-soft mt-2">
          <AuthorLinks authors={p.authors} total={p.authorCount} max={20} />
        </p>
        <dl className="mt-5">
          <MetaRow label="First posted">{formatDate(p.firstPostedAt)}</MetaRow>
          <MetaRow label="Withdrawn">{formatDate(p.withdrawnAt)}</MetaRow>
          <MetaRow label="Reason">{p.withdrawalReason ?? 'Not given'}</MetaRow>
          {p.doi ? (
            <MetaRow label="DOI">
              <a className="link" href={doiUrl(p.doi)}>
                {p.doi}
              </a>
            </MetaRow>
          ) : null}
        </dl>
        <p className="text-muted mt-5 text-sm">
          The record stays so that citations and DOIs continue to resolve. The manuscript is no
          longer available.
        </p>
      </div>
    </div>
  )
}

export default function PreprintPage() {
  const { id = '' } = useParams()
  const { data: p, error, isLoading } = usePreprint(id)
  const { data: ctx } = useAppContext()

  useEffect(() => {
    if (p) document.title = `${p.title} — PsyArXiv`
    return () => {
      document.title = 'PsyArXiv'
    }
  }, [p])

  if (isLoading) return <Loading label="Loading preprint…" />
  if (error?.statusCode === 404)
    return (
      <div className="page py-24 text-center">
        <h1 className="text-2xl">Preprint not found</h1>
        <p className="text-muted mt-2">There's no preprint with the id “{id}”.</p>
        <Link to="/search" className="btn btn-primary mt-6">
          Search preprints
        </Link>
      </div>
    )
  if (error || !p)
    return (
      <div className="page py-8">
        <ErrorNote error={error} />
      </div>
    )

  const isModerator = ctx?.capabilities.isModerator
  const isSubmitter = !!ctx?.user && p.submitterId === ctx.user.id

  const moderatorBar = isModerator ? (
    <div className="border-line bg-brand-50 border-b">
      <div className="page flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span className="text-ink-soft">Moderator view</span>
        <Link to={`/moderation/preprint/${p.id}`} className="link font-medium">
          Withdraw or review history
        </Link>
      </div>
    </div>
  ) : null

  if (p.state === 'withdrawn')
    return (
      <>
        {moderatorBar}
        <Tombstone p={p} />
      </>
    )

  return (
    <>
      {moderatorBar}
      <div className="page py-8">
        <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
          <article className="min-w-0">
            <div className="mb-3 flex flex-wrap gap-2">
              {p.subjects.map((s) => (
                <Link
                  key={s.id}
                  to={`/subjects/${s.id}`}
                  className="badge border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-300"
                >
                  {s.name}
                </Link>
              ))}
            </div>

            <h1 className="text-3xl leading-tight">{p.title}</h1>
            <p className="text-ink-soft mt-3">
              <AuthorLinks authors={p.authors} total={p.authorCount} max={50} orcid />
            </p>
            <p className="text-muted mt-2 text-sm">
              First posted {formatDate(p.firstPostedAt)}
              {p.version > 1
                ? ` · Version ${p.version} posted ${formatDate(p.versionPostedAt)}`
                : ''}
            </p>

            {p.hasData || p.hasPrereg ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {p.hasData ? <DataBadge /> : null}
                {p.hasPrereg ? <PreregBadge /> : null}
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {p.fileUrl ? (
                <a href={p.fileUrl} target="_blank" rel="noreferrer" className="btn btn-accent">
                  <Download className="h-4 w-4" aria-hidden="true" />{' '}
                  {p.source === 'native' ? 'View manuscript' : 'Download PDF'}
                </a>
              ) : null}
              <a
                href={`/api/v1/preprints/${p.id}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary"
              >
                <Code2 className="h-4 w-4" aria-hidden="true" /> Data in the API
              </a>
              {p.source === 'osf' ? (
                <span className="text-muted text-xs">File served from OSF until migration.</span>
              ) : null}
            </div>

            {isSubmitter ? (
              <div className="border-line bg-paper mt-6 flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
                <span className="mr-2 font-medium">You submitted this preprint.</span>
                <Link to={`/submit/new?version=${p.id}`} className="btn btn-secondary btn-sm">
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" /> Submit a new version
                </Link>
                <Link to={`/my/withdraw/${p.id}`} className="btn btn-ghost btn-sm">
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Request withdrawal
                </Link>
              </div>
            ) : null}

            {p.abstract ? (
              <section className="mt-8">
                <h2 className="mb-2 text-xl">Abstract</h2>
                <p className="text-ink-soft leading-relaxed whitespace-pre-line">{p.abstract}</p>
              </section>
            ) : null}

            {p.tags.length ? (
              <section className="mt-8">
                <h2 className="mb-2 text-xl">Keywords</h2>
                <ul className="flex flex-wrap gap-2">
                  {p.tags.map((t) => (
                    <li key={t}>
                      <Link
                        to={`/search?q=${encodeURIComponent(`tag:"${t}"`)}`}
                        className="badge border-line bg-surface text-ink-soft hover:border-brand-300"
                      >
                        {t}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="mt-8 space-y-4">
              <h2 className="text-xl">Open science and disclosures</h2>
              <LinkList title="Data" status={p.dataStatus} links={p.dataLinks} />
              <LinkList title="Preregistration" status={p.preregStatus} links={p.preregLinks} />
              <LinkList
                title="Materials and code"
                status={p.materialsStatus}
                links={p.materialsLinks}
              />
              <div>
                <h3 className="text-ink font-sans text-sm font-semibold">Conflict of interest</h3>
                <p className="text-ink-soft mt-1 text-sm">
                  {p.hasCoi == null
                    ? 'Not stated.'
                    : p.hasCoi
                      ? p.coiStatement || 'The authors declare a conflict of interest.'
                      : 'The authors declare no conflict of interest.'}
                </p>
              </div>
            </section>
          </article>

          <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="card p-4">
              <dl>
                <MetaRow label="First posted">{formatDate(p.firstPostedAt)}</MetaRow>
                <MetaRow label="This version">
                  v{p.version}, {formatDate(p.versionPostedAt)}
                </MetaRow>
                {p.doi ? (
                  <MetaRow label="DOI">
                    <a href={doiUrl(p.doi)} target="_blank" rel="noreferrer" className="link">
                      {p.doi}
                    </a>
                  </MetaRow>
                ) : null}
                {p.publicationDoi ? (
                  <MetaRow label="Published as">
                    <a
                      href={doiUrl(p.publicationDoi)}
                      target="_blank"
                      rel="noreferrer"
                      className="link"
                    >
                      {p.publicationDoi}
                    </a>
                  </MetaRow>
                ) : null}
                <MetaRow label="License">{p.license?.name ?? 'None'}</MetaRow>
                <MetaRow label="Authors">{p.authorCount}</MetaRow>
                <MetaRow label="Language">{p.language.toUpperCase()}</MetaRow>
              </dl>
            </div>
            <Versions p={p} />
            <CiteBox p={p} />
            <ShareLinks p={p} />
          </aside>
        </div>
      </div>
    </>
  )
}
