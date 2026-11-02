/**
 * Preprint-page sections built on the OSF import: the full version history (each version its
 * own DOI and file; pre-2025 versions' replaced files as sub-versions 1.1, 1.2…), the linked
 * supplements, and the author list with affiliations and ORCID verification.
 */
import { Download, ExternalLink, Eye, FolderOpen, Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { formatDate } from '~/components/ui'
import { doiUrl, type PreprintRecord, type PreprintVersion } from '~/lib/catalog'
import { documentKind } from '~/shared/documents'
import { preprintPath } from '~/shared/preprint-urls'

import { OrcidBadge, SideSection } from './bits'

/** What the manuscript viewer shows: a version, or one of its sub-versions. */
export interface Viewing {
  label: string
  postedAt: string | null
  viewUrl: string | null
  fileUrl: string | null
  fileName: string | null
  contentType: string | null
}

/** Our own copy of the file, which the page can show or convert, rather than OSF's link. */
export function isOwnFile(v: Viewing): boolean {
  return !!v.fileUrl?.startsWith('/files/')
}

/** The page can show it: in the browser's viewer, OSF's, or converted from Word or Markdown. */
export function canView(v: Viewing): boolean {
  return !!v.viewUrl || (isOwnFile(v) && documentKind(v.contentType, v.fileName) !== 'other')
}

/** The current version's latest file, which the page opens on. */
export function currentViewing(p: PreprintRecord): Viewing {
  const v = p.versions.find((x) => x.version === p.version)
  const last = v?.subVersions?.at(-1)
  return {
    label: last?.label ?? String(p.version),
    postedAt: last?.postedAt ?? v?.postedAt ?? p.versionPostedAt,
    viewUrl: p.viewUrl ?? v?.viewUrl ?? null,
    fileUrl: last?.fileUrl ?? p.fileUrl,
    fileName: last?.fileName ?? v?.fileName ?? null,
    contentType: last?.contentType ?? v?.contentType ?? null,
  }
}

/**
 * Opens a sub-version of the version on screen in this page's viewer (sub-versions have no
 * page of their own). The one already open has no button; its row is marked instead.
 */
function ViewButton({
  viewing,
  target,
  onView,
}: {
  viewing: string | undefined
  target: Viewing
  onView?: ((v: Viewing) => void) | undefined
}) {
  if (!onView || !canView(target) || viewing === target.label) return null
  return (
    <button type="button" className="btn-link text-xs" onClick={() => onView(target)}>
      <Eye className="h-3 w-3" aria-hidden="true" /> View
      <span className="sr-only"> version {target.label}</span>
    </button>
  )
}

/** Another version: a link to its page. */
function ViewLink({ href, version }: { href: string; version: number }) {
  return (
    <Link to={href} className="btn-link text-xs">
      <Eye className="h-3 w-3" aria-hidden="true" /> View
      <span className="sr-only"> version {version}</span>
    </Link>
  )
}

function VersionItem({
  v,
  current,
  href,
  files,
  viewing,
  onView,
}: {
  v: PreprintVersion
  current: boolean
  /** The version's page; null for the one being shown, or when versions aren't linked. */
  href: string | null
  files: boolean
  viewing?: string | undefined
  onView?: ((v: Viewing) => void) | undefined
}) {
  const withdrawn = v.state === 'withdrawn'
  const subs = v.subVersions ?? []
  // The version whose page this is: its sub-versions open in the viewer here.
  const onThisPage = !href && !!onView
  return (
    <li className="border-line border-b pb-3 text-sm last:border-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">
          {href ? (
            <Link to={href} className="link">
              Version {v.version}
            </Link>
          ) : (
            <>Version {v.version}</>
          )}
          {current ? (
            <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-1.5">Latest</span>
          ) : null}
          {onThisPage ? (
            <span className="badge border-line bg-surface text-ink-soft ml-1.5">Viewing</span>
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
      ) : files && subs.length ? (
        <>
          {href ? (
            <div className="mt-1">
              <ViewLink href={href} version={v.version} />
            </div>
          ) : null}
          <ol className="border-line mt-2 space-y-1.5 border-l-2 pl-3">
            {[...subs].reverse().map((s) => {
              const open = onThisPage && viewing === s.label
              return (
                <li
                  key={s.label}
                  className="flex items-baseline justify-between gap-2 text-xs"
                  aria-current={open ? 'true' : undefined}
                >
                  <span className="min-w-0">
                    <span
                      className={open ? 'text-brand-700 font-semibold' : 'text-ink font-medium'}
                    >
                      {s.label}
                    </span>
                    <span className="text-muted"> · {formatDate(s.postedAt)}</span>
                    {open ? <span className="sr-only"> (open in the viewer)</span> : null}
                  </span>
                  <span className="flex shrink-0 gap-2.5">
                    {onThisPage ? (
                      <ViewButton
                        viewing={viewing}
                        target={{
                          label: s.label,
                          postedAt: s.postedAt,
                          viewUrl: s.viewUrl,
                          fileUrl: s.fileUrl,
                          fileName: s.fileName ?? null,
                          contentType: s.contentType ?? null,
                        }}
                        onView={onView}
                      />
                    ) : null}
                    {s.fileUrl ? (
                      <a href={s.fileUrl} className="btn-link text-xs">
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span className="sr-only">Download version {s.label}</span>
                      </a>
                    ) : null}
                  </span>
                </li>
              )
            })}
          </ol>
        </>
      ) : files && v.fileUrl ? (
        <div className="mt-1 flex gap-3">
          {href ? <ViewLink href={href} version={v.version} /> : null}
          <a href={v.fileUrl} target="_blank" rel="noreferrer" className="btn-link text-xs">
            <Download className="h-3 w-3" aria-hidden="true" /> Download
            <span className="sr-only"> version {v.version} (opens in a new tab)</span>
          </a>
        </div>
      ) : null}
    </li>
  )
}

/**
 * Version numbers with no public version: OSF keeps the number of a version that was submitted
 * and not posted (rejected, or still under review), so the list can skip from 1 to 3.
 */
function gapNote(from: number, to: number): string {
  return from === to
    ? `Version ${from} was submitted but not posted.`
    : `Versions ${from} to ${to} were submitted but not posted.`
}

/**
 * Every version, newest first, each with its own DOI (crum V1), and the sub-versions of
 * pre-2025 versions. `files` is false on a tombstone: the history stays, the manuscripts don't.
 * Folded by default unless there is a single version with a single file.
 */
export function VersionHistory({
  p,
  shown,
  files = true,
  viewing,
  onView,
}: {
  p: PreprintRecord
  /** The version whose page this is; the others link to theirs. Omitted, nothing links. */
  shown?: number | undefined
  files?: boolean
  viewing?: string | undefined
  onView?: ((v: Viewing) => void) | undefined
}) {
  const subCount = p.versions.reduce((n, v) => n + (v.subVersions?.length ?? 0), 0)
  const items: ReactNode[] = []
  p.versions.forEach((v, i) => {
    items.push(
      <VersionItem
        key={v.version}
        v={v}
        current={v.version === p.version}
        href={shown != null && v.version !== shown ? preprintPath(p.id, v.version) : null}
        files={files}
        viewing={viewing}
        onView={onView}
      />,
    )
    const below = p.versions[i + 1]?.version ?? 0
    if (v.version - below > 1) {
      items.push(
        <li key={`gap-${v.version}`} className="text-muted border-line border-b pb-3 text-xs">
          {gapNote(below + 1, v.version - 1)}
        </li>,
      )
    }
  })
  const summary = [
    p.versions.length === 1 ? '1 version' : `${p.versions.length} versions`,
    subCount ? `${subCount} sub-versions` : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <SideSection
      title="Versions"
      summary={summary}
      defaultOpen={p.versions.length === 1 && !subCount}
    >
      <ol className="space-y-3">{items}</ol>
      {subCount ? (
        <p className="text-muted mt-3 text-xs">
          On OSF, a replacement manuscript could be stored as a new file within the same version,
          which was the usual practice before 2025. These files are listed as sub-versions (for
          example, 1.1 and 1.2) and share that version&apos;s DOI.
        </p>
      ) : null}
    </SideSection>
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
  const informative = p.authors.some((a) => a.affiliation || a.orcid)
  if (!informative) return null
  const withOrcid = p.authors.filter((a) => a.orcid).length
  return (
    <SideSection
      title="Authors and affiliations"
      summary={withOrcid ? `${withOrcid} with ORCID` : `${p.authors.length} authors`}
    >
      <ol className="divide-line divide-y">
        {p.authors.map((a, i) => (
          <li key={`${a.id}-${i}`} className="py-2 text-sm first:pt-0 last:pb-0">
            <Link
              to={`/authors/${encodeURIComponent(a.id)}`}
              className="text-ink hover:text-brand-700 font-medium hover:underline"
            >
              {a.name}
            </Link>
            {a.affiliation ? <div className="text-muted text-xs">{a.affiliation}</div> : null}
            {a.orcid ? (
              <div className="mt-0.5">
                <OrcidBadge orcid={a.orcid} verified={a.orcidVerified} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </SideSection>
  )
}
