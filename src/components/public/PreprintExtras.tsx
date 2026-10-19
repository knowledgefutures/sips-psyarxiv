/**
 * Preprint-page sections built on the OSF import: the full version history (each version its
 * own DOI and file, with the OSF file-revision history where pre-2025 versions kept earlier
 * manuscripts), the linked supplements, and the author list with affiliations and ORCID
 * verification.
 */
import { Download, ExternalLink, FolderOpen, History, Lock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { formatDate } from '~/components/ui'
import { doiUrl, type PreprintRecord, type PreprintVersion } from '~/lib/catalog'

import { OrcidBadge, SideCard } from './bits'

const COLLAPSED = 5

/** The revision line under a version: earlier manuscripts on OSF, or the import placeholder. */
function Revisions({ v }: { v: PreprintVersion }) {
  if (v.fileRevisions == null) {
    return (
      <div className="mt-1.5">
        <span className="badge border-line bg-paper text-muted">
          <History className="h-3 w-3" aria-hidden="true" /> File revision history being imported
          from OSF
        </span>
      </div>
    )
  }
  if (v.fileRevisions > 1) {
    const earlier = v.fileRevisions - 1
    return (
      <p className="text-ink-soft mt-1 flex items-center gap-1 text-xs">
        <History className="h-3 w-3 shrink-0" aria-hidden="true" />
        {earlier} earlier file revision{earlier === 1 ? '' : 's'} on OSF (versions before 2025
        stored earlier manuscripts this way)
      </p>
    )
  }
  return null
}

function VersionItem({
  v,
  current,
  files,
}: {
  v: PreprintVersion
  current: boolean
  files: boolean
}) {
  const withdrawn = v.state === 'withdrawn'
  return (
    <li className="border-line border-b pb-3 text-sm last:border-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">
          Version {v.version}
          {current ? (
            <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-1.5">
              Current
            </span>
          ) : null}
        </span>
        <span className="text-muted text-xs">{formatDate(v.postedAt)}</span>
      </div>
      {v.doi ? (
        <div className="mt-0.5">
          <a
            href={doiUrl(v.doi)}
            className="link text-xs break-all"
            target="_blank"
            rel="noreferrer"
          >
            {v.doi}
          </a>
        </div>
      ) : null}
      {withdrawn ? (
        <div className="bg-accent-50 text-accent-700 mt-1 rounded px-2 py-1 text-xs">
          <span className="font-semibold">Withdrawn {formatDate(v.withdrawnAt)}.</span>{' '}
          {v.withdrawalReason ?? ''}
        </div>
      ) : files && v.fileUrl ? (
        <div className="mt-1">
          <a href={v.fileUrl} target="_blank" rel="noreferrer" className="btn-link text-xs">
            <Download className="h-3 w-3" aria-hidden="true" /> Version {v.version} file
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      ) : null}
      {!withdrawn ? <Revisions v={v} /> : null}
    </li>
  )
}

/**
 * Every version, newest first, each with its own DOI (crum V1). `files` is false on a
 * tombstone: the history stays, the manuscripts don't.
 */
export function VersionHistory({ p, files = true }: { p: PreprintRecord; files?: boolean }) {
  const [all, setAll] = useState(false)
  const shown = all ? p.versions : p.versions.slice(0, COLLAPSED)
  return (
    <SideCard
      id="versions"
      title={p.versions.length === 1 ? 'Version' : `${p.versions.length} versions`}
    >
      <ol className="space-y-3">
        {shown.map((v) => (
          <VersionItem key={v.version} v={v} current={v.version === p.version} files={files} />
        ))}
      </ol>
      {p.versions.length > COLLAPSED ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm mt-3 w-full"
          aria-expanded={all}
          onClick={() => setAll((a) => !a)}
        >
          {all ? 'Show fewer' : `Show all ${p.versions.length} versions`}
        </button>
      ) : null}
    </SideCard>
  )
}

/** The OSF project linked as supplements (data, materials, code), by its status. */
export function Supplements({ p }: { p: PreprintRecord }) {
  const s = p.supplements
  if (!s) return null
  return (
    <div>
      <h3 className="text-ink font-sans text-sm font-semibold">Supplemental materials</h3>
      {s.status === 'private' ? (
        <p className="text-ink-soft mt-1 flex items-center gap-1.5 text-sm">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> The linked OSF project is
          private.
        </p>
      ) : s.status === 'deleted' ? (
        <p className="text-ink-soft mt-1 text-sm">The linked OSF project is no longer available.</p>
      ) : (
        <p className="mt-1 text-sm">
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer"
            className="link inline-flex items-center gap-1"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Project files on OSF
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
          <span className="text-muted ml-2 text-xs">Hosted on OSF</span>
        </p>
      )}
      <p className="text-muted mt-1 text-xs">
        Supplements linked from OSF will move to PsyArXiv during the migration.
      </p>
    </div>
  )
}

/**
 * Authors with what we know about each: affiliation from their OSF profile and their ORCID,
 * marked verified when OSF confirmed it. Shown only when at least one author has either.
 */
export function AuthorDetails({ p }: { p: PreprintRecord }) {
  const [all, setAll] = useState(false)
  const informative = p.authors.some((a) => a.affiliation || a.orcid)
  if (!informative) return null
  const shown = all ? p.authors : p.authors.slice(0, 10)
  return (
    <section className="mt-8" aria-labelledby="authors">
      <h2 id="authors" className="mb-3 text-xl">
        Authors
      </h2>
      <ol className="divide-line divide-y">
        {shown.map((a, i) => (
          <li
            key={`${a.id}-${i}`}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
          >
            <div className="min-w-0">
              <Link
                to={`/authors/${encodeURIComponent(a.id)}`}
                className="text-ink hover:text-brand-700 font-medium hover:underline"
              >
                {a.name}
              </Link>
              {a.affiliation ? <div className="text-muted text-sm">{a.affiliation}</div> : null}
            </div>
            {a.orcid ? <OrcidBadge orcid={a.orcid} verified={a.orcidVerified} /> : null}
          </li>
        ))}
      </ol>
      {p.authors.length > 10 ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm mt-2"
          aria-expanded={all}
          onClick={() => setAll((x) => !x)}
        >
          {all ? 'Show fewer' : `Show all ${p.authors.length} authors`}
        </button>
      ) : null}
    </section>
  )
}
