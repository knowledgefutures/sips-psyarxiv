/**
 * Preprint-page sections built on the OSF import: the full version history (each version its
 * own DOI and file; pre-2025 versions' replaced files as sub-versions 1.1, 1.2…), the linked
 * supplements, and the author list with affiliations and ORCID verification.
 */
import { ArrowRight, Download, ExternalLink, FolderOpen, Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { DoiValue } from '~/components/DoiValue'
import { formatDate } from '~/components/ui'
import { type PreprintRecord, type PreprintVersion, type SubVersion } from '~/lib/catalog'
import { documentKind } from '~/shared/documents'
import { shownDoi, type SideBoxDoi, type VersionDoiState } from '~/shared/dois'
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

/** One earlier file of a version (a sub-version, 2.1), as the viewer shows it. */
export function subViewing(sub: SubVersion): Viewing {
  return {
    label: sub.label,
    postedAt: sub.postedAt,
    viewUrl: sub.viewUrl,
    fileUrl: sub.fileUrl,
    fileName: sub.fileName ?? null,
    contentType: sub.contentType ?? null,
  }
}

/** The address on screen: a version, and the sub-version when it is an earlier file. */
export interface Shown {
  version: number
  sub: number | null
}

/**
 * The first row of a version page's side box (`sideBoxDoi`): one DOI on the latest version's page;
 * on an older version or an earlier file, a link to the latest instead, since this version's own
 * DOI is listed under Versions.
 */
export function SideBoxDoiRow({
  p,
  doi,
}: {
  p: Pick<PreprintRecord, 'id' | 'version'>
  doi: SideBoxDoi
}) {
  if (!doi) return null
  if (doi.kind === 'doi')
    return (
      // The first row, the whole width and with no visible label, so a long DOI keeps its line.
      <div className="border-line border-b py-2.5 text-sm last:border-0">
        <dt className="sr-only">DOI</dt>
        <dd className="text-ink font-medium">
          <DoiValue shown={doi.shown} />
        </dd>
      </div>
    )
  return (
    <div className="border-line border-b py-2.5 last:border-0">
      <dt className="sr-only">Latest version</dt>
      <dd className="border-brand-200 bg-brand-50 text-ink flex gap-2 rounded-md border px-3 py-2 text-sm">
        <ArrowRight className="text-brand-600 mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <Link to={preprintPath(p.id, p.version)} className="link font-medium">
            Go to latest (version {p.version})
          </Link>
          {doi.own ? (
            <span className="text-muted mt-0.5 block text-xs">
              This version&apos;s DOI is listed under Versions.
            </span>
          ) : null}
        </span>
      </dd>
    </div>
  )
}

/** A label that links to its page, or, for the page on screen, is marked instead. */
function PageLink({
  to,
  here,
  className,
  children,
}: {
  to: string | null
  here: boolean
  className?: string
  children: ReactNode
}) {
  if (here)
    return (
      <span className={`text-brand-700 font-semibold ${className ?? ''}`} aria-current="page">
        {children}
      </span>
    )
  if (!to) return <span className={className}>{children}</span>
  return (
    <Link to={to} className={`link ${className ?? ''}`}>
      {children}
    </Link>
  )
}

function DownloadIcon({ url, label }: { url: string; label: string }) {
  return (
    <a href={url} className="btn-link relative z-10 text-xs">
      <Download className="h-3 w-3" aria-hidden="true" />
      <span className="sr-only">Download version {label}</span>
    </a>
  )
}

/**
 * One version in the list. Every version and sub-version is a link to its own page (the last
 * sub-version is the version's page); the one on screen is marked rather than linked.
 */
/** `1,234 views`, `1 download`. */
export function countLabel(n: number, noun: string): string {
  return `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`
}

function VersionItem({
  p,
  v,
  shown,
  files,
  live,
}: {
  p: PreprintRecord
  v: PreprintVersion
  shown: Shown | undefined
  files: boolean
  live: VersionDoiState | undefined
}) {
  const withdrawn = v.state === 'withdrawn'
  const doi = shownDoi(v, live)
  const subs = v.subVersions ?? []
  const last = subs.at(-1)
  const thisVersion = shown?.version === v.version
  // Links only on a version's page; the tombstone lists versions without them.
  const link = (sub: number | null) => (shown ? preprintPath(p.id, v.version, sub) : null)
  return (
    <li className="border-line border-b pb-3 text-sm last:border-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">
          <PageLink to={link(null)} here={thisVersion && shown?.sub == null}>
            Version {v.version}
          </PageLink>
          {v.version === p.version ? (
            <span className="badge border-brand-200 bg-brand-50 text-brand-700 ml-1.5">Latest</span>
          ) : null}
          {thisVersion ? (
            <span className="badge border-line bg-surface text-ink-soft ml-1.5">Viewing</span>
          ) : null}
        </span>
        <span className="text-muted text-xs">{formatDate(v.postedAt)}</span>
      </div>
      {doi ? (
        <div className="mt-0.5 text-xs">
          <DoiValue shown={doi} pending="DOI being registered" />
        </div>
      ) : null}
      {files && !withdrawn && v.metrics && p.versions.length > 1 ? (
        <div className="text-muted mt-0.5 text-xs">
          {countLabel(v.metrics.views, 'view')} · {countLabel(v.metrics.downloads, 'download')}
        </div>
      ) : null}
      {withdrawn ? (
        <div className="bg-accent-50 text-accent-700 mt-1 rounded px-2 py-1 text-xs">
          <span className="font-semibold">Withdrawn {formatDate(v.withdrawnAt)}.</span>{' '}
          {v.withdrawalReason ?? ''}
        </div>
      ) : files && subs.length ? (
        <ol className="border-line mt-2 space-y-1.5 border-l-2 pl-3">
          {[...subs].reverse().map((s) => {
            const isLast = s === last
            const here = thisVersion && (shown?.sub ?? last?.revision) === s.revision
            const to = here ? null : link(isLast ? null : s.revision)
            // The whole row is the link (its ::after covers the row); the download icon sits
            // above it.
            return (
              <li
                key={s.label}
                aria-current={here ? 'page' : undefined}
                className={`group relative -mx-1.5 flex items-baseline justify-between gap-2 rounded px-1.5 py-0.5 text-xs ${
                  here ? 'bg-brand-100' : to ? 'hover:bg-brand-50' : ''
                }`}
              >
                <span className="min-w-0">
                  {to ? (
                    <Link
                      to={to}
                      className="text-brand-700 focus-visible:after:ring-brand-500 font-medium group-hover:underline after:absolute after:inset-0 after:rounded focus-visible:outline-none focus-visible:after:ring-2"
                    >
                      {s.label}
                    </Link>
                  ) : (
                    <span
                      className={here ? 'text-brand-700 font-semibold' : 'text-ink font-medium'}
                    >
                      {s.label}
                    </span>
                  )}
                  <span className="text-muted"> · {formatDate(s.postedAt)}</span>
                </span>
                {s.fileUrl ? <DownloadIcon url={s.fileUrl} label={s.label} /> : null}
              </li>
            )
          })}
        </ol>
      ) : files && v.fileUrl ? (
        <div className="mt-1">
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
 * pre-2025 versions, each a link to its page. `files` is false on a tombstone: the history
 * stays, the manuscripts don't. Folded by default unless there is a single version with a
 * single file.
 */
export function VersionHistory({
  p,
  shown,
  files = true,
  dois,
  open,
}: {
  p: PreprintRecord
  /** The address on screen; the others link to theirs. Omitted, nothing links. */
  shown?: Shown | undefined
  files?: boolean
  /** The version DOIs as they stand now (`useDoiStatus`), over the record's. */
  dois?: Map<number, VersionDoiState> | undefined
  /** Open from the start (an older version's page); by default only a single version is. */
  open?: boolean | undefined
}) {
  const subCount = p.versions.reduce((n, v) => n + (v.subVersions?.length ?? 0), 0)
  const items: ReactNode[] = []
  p.versions.forEach((v, i) => {
    items.push(
      <VersionItem
        key={v.version}
        p={p}
        v={v}
        shown={shown}
        files={files}
        live={dois?.get(v.version)}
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
      defaultOpen={open ?? (p.versions.length === 1 && !subCount)}
    >
      <ol className="space-y-3">{items}</ol>
      {subCount ? (
        <p className="text-muted mt-3 text-xs">
          On OSF, a replacement manuscript could be stored as a new file within the same version,
          which was the usual practice before 2025. These files are listed as sub-versions (for
          example, 1.1 and 1.2) and share that version&apos;s DOI. The last one is the version
          itself.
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

/**
 * Views and downloads of the work, all versions: OSF's counts to the last snapshot plus this
 * site's. Under the record's details in the sidebar.
 */
export function UsageCounts({ p }: { p: PreprintRecord }) {
  const m = p.metrics
  if (!m) return null
  const note = m.osf
    ? `All versions. Includes ${m.osf.views.toLocaleString('en-US')} views and ${m.osf.downloads.toLocaleString('en-US')} downloads on OSF, counted to ${formatDate(m.osf.capturedAt)}.`
    : p.source === 'osf'
      ? 'All versions, on this site. The counts from OSF for this preprint are still being collected.'
      : 'All versions.'
  return (
    <div className="border-line border-t py-2.5">
      <dl className="grid grid-cols-2 gap-2">
        <div>
          <dt className="text-muted text-xs">Views</dt>
          <dd className="text-ink text-lg font-semibold tabular-nums">
            {m.views.toLocaleString('en-US')}
          </dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Downloads</dt>
          <dd className="text-ink text-lg font-semibold tabular-nums">
            {m.downloads.toLocaleString('en-US')}
          </dd>
        </div>
      </dl>
      <p className="text-muted mt-1 text-xs">{note}</p>
    </div>
  )
}
