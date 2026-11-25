/**
 * One version of a preprint, at `/preprint/<id>/v<n>`: that version's title, DOI, date, file,
 * abstract, authors and metadata, its own since it went public. An older version says a newer one exists;
 * `/preprint/<id>` goes to the latest (`index.tsx`). An earlier file of a pre-2025 version
 * (sub-version 2.1) is `/v2.1`. The address alone decides what the page shows: every version
 * and file is reached by its link, never swapped in place.
 *
 * The page: the header, the abstract and the manuscript itself in the main column (kept for
 * article content: the PDF now, HTML later), and the metadata in a dense sidebar whose longer
 * sections fold. The manuscript loads only when the reader asks for it, so the page itself
 * stays light (beta feedback: arXiv and bioRxiv link rather than embed). Versions each have
 * their own DOI (crum V1); pre-2025 versions list their replaced files as sub-versions (1.1,
 * 1.2…), which share it.
 * A withdrawn preprint keeps its whole page, files included, with a banner saying so and the
 * public reason (beta feedback #82). A removed one (a legal or ethical takedown) is a tombstone: dates,
 * DOI and the reason only. Moderators get a link to its history; the submitter of a posted
 * preprint gets "new version" and "request withdrawal".
 */
import {
  BookOpen,
  Download,
  ExternalLink,
  FilePlus2,
  History,
  ShieldAlert,
  Undo2,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import { DocumentPreview } from '~/components/DocumentPreview'
import { DoiValue } from '~/components/DoiValue'
import { AuthorLinks, DataBadge, MetaRow, PreregBadge, SideSection } from '~/components/public/bits'
import { CiteBox, ShareLinks } from '~/components/public/CiteShare'
import {
  AuthorDetails,
  canView,
  currentViewing,
  isOwnFile,
  subViewing,
  UsageCounts,
  Supplements,
  VersionHistory,
  type Viewing,
} from '~/components/public/PreprintExtras'
import { PageLoading, StatusPage } from '~/components/public/states'
import { formatDate, Page } from '~/components/ui'
import {
  doiUrl,
  usePreprint,
  type PreprintRecord,
  type PreprintVersion,
  type SubVersion,
} from '~/lib/catalog'
import { useAppContext } from '~/lib/context'
import { byVersion, useDoiStatus } from '~/lib/dois'
import { documentKind } from '~/shared/documents'
import { shownDoi } from '~/shared/dois'
import {
  parseVersionSegment,
  preprintPath,
  splitVersionedId,
  versionSegment,
} from '~/shared/preprint-urls'

import { PreprintNotFound, VersionNotFound } from '../_states'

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
          {status === 'no' ? 'The authors report none.' : 'Not applicable, per the authors.'}
        </p>
      )}
    </div>
  )
}

/**
 * The record as of one version: its title, abstract, DOI, date and file, and its own authors,
 * license, subjects, keywords, language and statements. A version imported from OSF without a
 * record of its own shows the preprint's. The work's (first posted, journal article, state,
 * supplements) are the same on every version.
 */
function atVersion(p: PreprintRecord, v: PreprintVersion): PreprintRecord {
  if (v.version === p.version) return p
  return {
    ...p,
    ...(v.metadata ?? {}),
    abstract: v.abstract === undefined ? p.abstract : v.abstract,
    title: v.title || p.title,
    doi: v.doi,
    version: v.version,
    versionPostedAt: v.postedAt,
    fileUrl: v.fileUrl,
    viewUrl: v.viewUrl ?? null,
  }
}

/** Above an older version, an earlier file, or a withdrawn version: what it is, and where the latest is. */
function VersionNotice({
  p,
  v,
  sub,
}: {
  p: PreprintRecord
  v: PreprintVersion
  sub: SubVersion | null
}) {
  const latest = v.version === p.version && !sub
  // A withdrawn preprint has its own banner above everything; this one is for a single version.
  if (p.state === 'withdrawn') return null
  if (latest && v.state !== 'withdrawn') return null
  return (
    <div
      role="note"
      className={`mb-5 flex gap-3 rounded-md border px-4 py-3 text-sm ${
        v.state === 'withdrawn'
          ? 'border-accent-400 bg-accent-50 text-ink'
          : 'border-brand-300 bg-brand-100 text-ink'
      }`}
    >
      <History
        className={`mt-0.5 h-4 w-4 shrink-0 ${v.state === 'withdrawn' ? 'text-accent-700' : 'text-brand-600'}`}
        aria-hidden="true"
      />
      <div>
        {v.state === 'withdrawn' ? (
          <p>
            <span className="text-accent-700 font-semibold">
              Version {v.version} was withdrawn {formatDate(v.withdrawnAt)}.
            </span>{' '}
            {v.withdrawalReason ?? ''}
          </p>
        ) : sub ? (
          <p>
            <span className="font-semibold">You are viewing version {sub.label}</span>, posted{' '}
            {formatDate(sub.postedAt)}: an earlier file of version {v.version}, which was later
            replaced.
          </p>
        ) : (
          <p>
            <span className="font-semibold">You are viewing version {v.version}</span>, posted{' '}
            {formatDate(v.postedAt)}. A newer version is available.
          </p>
        )}
        {!latest ? (
          <p className="mt-1">
            <Link to={preprintPath(p.id, p.version)} className="link font-medium">
              Go to the latest version (version {p.version}, posted {formatDate(p.versionPostedAt)})
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** At the top of a withdrawn preprint's page: when, and the public reason (#82, #132). */
function WithdrawnBanner({ p }: { p: PreprintRecord }) {
  return (
    <div
      role="note"
      className="border-accent-400 bg-accent-50 mb-6 rounded-md border-l-4 px-4 py-3"
    >
      <div className="text-accent-700 flex items-center gap-2 font-semibold">
        <ShieldAlert className="h-4 w-4" aria-hidden="true" /> This preprint was withdrawn on{' '}
        {formatDate(p.withdrawnAt)}
      </div>
      <p className="text-ink mt-1 whitespace-pre-line">
        {p.withdrawalReason ?? 'No reason was given.'}
      </p>
      <p className="text-ink-soft mt-2 text-sm">
        It should not be cited as current work. It stays available, so that citations and its DOI
        still resolve.
      </p>
    </div>
  )
}

/** A removed preprint: a takedown, so only the dates, the DOI and the reason (#82). */
function RemovedTombstone({ p }: { p: PreprintRecord }) {
  return (
    <Page width="reading">
      <div className="card border-accent-400 p-6">
        <div className="text-accent-700 flex items-center gap-2 text-sm font-semibold">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" /> This preprint has been removed
        </div>
        <h1 className="mt-3 text-2xl">Removed preprint</h1>
        <p className="text-ink mt-3 whitespace-pre-line">
          {p.removalReason ?? 'It was removed for legal or ethical reasons.'}
        </p>
        <dl className="mt-5">
          <MetaRow label="First posted">{formatDate(p.firstPostedAt)}</MetaRow>
          <MetaRow label="Removed">{formatDate(p.removedAt)}</MetaRow>
          {p.doi ? (
            <MetaRow label="DOI">
              <a className="link break-all" href={doiUrl(p.doi)}>
                {doiUrl(p.doi)}
              </a>
            </MetaRow>
          ) : null}
          {p.baseDoi ? (
            <MetaRow label="DOI, all versions">
              <a className="link break-all" href={doiUrl(p.baseDoi)}>
                {doiUrl(p.baseDoi)}
              </a>
            </MetaRow>
          ) : null}
        </dl>
        <p className="text-muted mt-5 text-sm">
          PsyArXiv removes a preprint only for legal or ethical reasons. This record stays so that
          its DOI still resolves.
        </p>
      </div>
    </Page>
  )
}

/** Abstracts past this length start folded to a few lines. */
const LONG_ABSTRACT = 700

function Abstract({ text }: { text: string }) {
  const long = text.length > LONG_ABSTRACT
  const [open, setOpen] = useState(!long)
  return (
    <section className="mt-6" aria-labelledby="abstract-h">
      <h2 id="abstract-h" className="mb-2 text-xl">
        Abstract
      </h2>
      <p
        id="abstract-text"
        className={`text-ink-soft leading-relaxed whitespace-pre-line ${open ? '' : 'line-clamp-5'}`}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          className="btn-link mt-1"
          aria-expanded={open}
          aria-controls="abstract-text"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Show less' : 'Show full abstract'}
        </button>
      ) : null}
    </section>
  )
}

/**
 * The manuscript, embedded from our own copy: PDFs and text in the browser's viewer, Word and
 * Markdown converted for reading (DocumentPreview), anything else as a download. The few
 * imported files that could not be copied still open in OSF's viewer. The main column is
 * reserved for this, so HTML renderings can take its place later.
 */
function Manuscript({
  p,
  viewing,
  shown,
  onShow,
}: {
  p: PreprintRecord
  viewing: Viewing
  shown: boolean
  onShow: () => void
}) {
  const title = `Manuscript, version ${viewing.label}: ${p.title}`
  const frame = 'border-line h-[85vh] min-h-[32rem] w-full overflow-hidden rounded-md border'
  const own = isOwnFile(viewing)
  const displayable = own ? !!viewing.fileUrl : !!viewing.viewUrl
  return (
    <section className="mt-8" aria-labelledby="manuscript-h">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="manuscript-h" className="scroll-mt-24 text-xl">
          Manuscript
        </h2>
        <p className="text-muted text-xs">
          Version {viewing.label}
          {viewing.postedAt ? `, ${formatDate(viewing.postedAt)}` : ''}
          {viewing.viewUrl ? (
            <>
              {' '}
              <a
                href={viewing.viewUrl}
                target="_blank"
                rel="noreferrer"
                className="link inline-flex items-center gap-1"
              >
                Open in a new tab <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </>
          ) : viewing.fileUrl && canView(viewing) ? (
            <>
              {' '}
              <a href={viewing.fileUrl} className="link inline-flex items-center gap-1">
                Download the original <Download className="h-3 w-3" aria-hidden="true" />
              </a>
            </>
          ) : null}
        </p>
      </div>
      {displayable && !shown ? (
        <div className="card flex flex-col items-center gap-3 p-8 text-center text-sm">
          <button type="button" className="btn btn-secondary" onClick={onShow}>
            <BookOpen className="h-4 w-4" aria-hidden="true" /> Read the manuscript here
          </button>
          <p className="text-muted text-xs">Loads the {fileKindLabel(viewing)} in this page.</p>
        </div>
      ) : own && viewing.fileUrl ? (
        <DocumentPreview
          key={viewing.fileUrl}
          url={readUrl(viewing.fileUrl)}
          mime={viewing.contentType}
          name={viewing.fileName}
          title={title}
          className={frame}
        />
      ) : viewing.viewUrl ? (
        <iframe
          key={viewing.viewUrl}
          title={title}
          src={readUrl(viewing.viewUrl)}
          className={`bg-paper ${frame}`}
          loading="lazy"
        />
      ) : (
        <div className="card text-ink-soft flex flex-col items-center gap-3 p-8 text-center text-sm">
          <p>This file cannot be displayed in the browser.</p>
          {viewing.fileUrl ? (
            <a href={viewing.fileUrl} className="btn btn-secondary btn-sm">
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download the manuscript
            </a>
          ) : null}
        </div>
      )}
    </section>
  )
}

/**
 * The address the page's own viewer loads a file from: ours carry `?read=1`, so the file
 * request counts as reading in the page rather than a download (src/worker/usage.ts).
 */
function readUrl(url: string): string {
  return url.startsWith('/files/') ? `${url}${url.includes('?') ? '&' : '?'}read=1` : url
}

function fileKindLabel(v: Viewing): string {
  const kind = documentKind(v.contentType, v.fileName)
  return kind === 'pdf' ? 'PDF' : kind === 'docx' ? 'Word file' : 'file'
}

/** The download button's label, by the shown file's type. */
function downloadLabel(v: Viewing): string {
  const kind = documentKind(v.contentType, v.fileName)
  return kind === 'pdf' ? 'Download PDF' : kind === 'docx' ? 'Download Word file' : 'Download'
}

/** Subjects and keywords together (they were above the title and in the sidebar). */
function SubjectsAndKeywords({ p }: { p: PreprintRecord }) {
  if (!p.subjects.length && !p.tags.length) return null
  return (
    <SideSection title="Subjects and keywords" defaultOpen>
      <div className="space-y-3">
        {p.subjects.length ? (
          <div>
            <h3 className="text-ink font-sans text-sm font-semibold">Subjects</h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {p.subjects.map((s) => (
                <li key={s.id}>
                  <Link
                    to={`/subjects/${s.id}`}
                    className="badge border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-300"
                  >
                    {s.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {p.tags.length ? (
          <div>
            <h3 className="text-ink font-sans text-sm font-semibold">Keywords</h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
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
          </div>
        ) : null}
      </div>
    </SideSection>
  )
}

function Disclosures({ p }: { p: PreprintRecord }) {
  const marks = [p.hasData ? 'Data' : null, p.hasPrereg ? 'Preregistered' : null]
    .filter(Boolean)
    .join(', ')
  return (
    <SideSection title="Open science and disclosures" summary={marks || undefined} defaultOpen>
      <div className="space-y-3">
        <LinkList title="Data" status={p.dataStatus} links={p.dataLinks} />
        <LinkList title="Preregistration" status={p.preregStatus} links={p.preregLinks} />
        <LinkList title="Materials and code" status={p.materialsStatus} links={p.materialsLinks} />
        <Supplements p={p} />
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
      </div>
    </SideSection>
  )
}

export default function PreprintVersionPage() {
  const { id = '', version = '' } = useParams()
  const parsed = parseVersionSegment(version)
  const split = splitVersionedId(id)
  // Non-canonical forms (`7hcjw_v2/…`, `/2`, `/V2.1`) go to the clean path; the Worker 301s
  // them on a direct visit.
  if (split) return <Navigate replace to={preprintPath(split.id, split.version)} />
  if (parsed && version !== versionSegment(parsed.version, parsed.sub))
    return <Navigate replace to={preprintPath(id, parsed.version, parsed.sub)} />
  return (
    <VersionPage id={id} n={parsed?.version ?? null} r={parsed?.sub ?? null} segment={version} />
  )
}

function VersionPage({
  id,
  n,
  r,
  segment,
}: {
  id: string
  n: number | null
  r: number | null
  segment: string
}) {
  const { data: work, error, isLoading } = usePreprint(id)
  const { data: ctx } = useAppContext()
  // A version accepted here without a real DOI, or a base DOI not yet real, may have one on its
  // way, or a test one.
  const doiStatus = useDoiStatus(
    work?.id,
    !!work &&
      work.state !== 'removed' &&
      ((work.source === 'native' && (work.versions.some((x) => !x.doi) || !work.baseDoi)) ||
        work.versions.some((x) => x.doiPending) ||
        !!work.baseDoiPending),
  )
  const liveDois = byVersion(doiStatus.data)
  // The page whose manuscript the reader asked to load; another page starts closed.
  const [shownFor, setShownFor] = useState<string | null>(null)

  const v = work?.versions.find((x) => x.version === n)
  const subs = v?.subVersions ?? []
  const sub = r == null ? null : (subs.find((s) => s.revision === r) ?? null)
  const p = work && v ? atVersion(work, v) : null
  const key = `${id}/${segment}`

  // One view per page shown (this address, once the record is here), whatever the reader does
  // next. Sent as a beacon so leaving the page doesn't cancel it.
  const shownVersion = work && v ? v.version : null
  useEffect(() => {
    if (shownVersion == null) return
    const body = JSON.stringify({ preprint: id, version: shownVersion })
    try {
      if (!navigator.sendBeacon?.('/api/usage', new Blob([body], { type: 'application/json' })))
        void fetch('/api/usage', { method: 'POST', body, keepalive: true }).catch(() => {})
    } catch {
      // Counting never gets in the reader's way.
    }
  }, [id, segment, shownVersion])

  const title = p?.title
  useEffect(() => {
    if (title) document.title = `${title} | PsyArXiv`
    return () => {
      document.title = 'PsyArXiv'
    }
  }, [title])

  if (isLoading) return <PageLoading label="Loading preprint" variant="block" />
  if (error?.statusCode === 404) return <PreprintNotFound id={id} />
  if (error || !work) return <StatusPage title="This preprint could not be loaded" error={error} />
  if (!v || !p || (r != null && !sub)) return <VersionNotFound id={work.id} version={segment} />
  // A version's last file is the version itself.
  if (sub && sub === subs.at(-1)) return <Navigate replace to={preprintPath(work.id, v.version)} />

  const isModerator = ctx?.capabilities.isModerator
  const isSubmitter = !!ctx?.user && p.submitterId === ctx.user.id
  const versionGone = v.state === 'removed'
  const shown = shownDoi(v, liveDois.get(v.version))
  // The preprint's DOI, for every version: it resolves to the latest.
  const shownBase = shownDoi(
    { doi: work.baseDoi ?? null, doiPending: !!work.baseDoiPending },
    doiStatus.data?.base ?? undefined,
  )
  const viewing = sub ? subViewing(sub) : currentViewing(p)

  const moderatorBar = isModerator ? (
    <div className="border-line bg-brand-50 border-b">
      <div className="page flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span className="text-ink-soft">Moderator view</span>
        <Link to={`/staff/preprints/${p.id}`} className="link font-medium">
          Staff page
        </Link>
      </div>
    </div>
  ) : null

  if (work.state === 'removed')
    return (
      <>
        {moderatorBar}
        <RemovedTombstone p={work} />
      </>
    )
  const withdrawn = work.state === 'withdrawn'

  return (
    <>
      {moderatorBar}
      <Page>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <article className="min-w-0">
            {withdrawn ? <WithdrawnBanner p={work} /> : null}
            <VersionNotice p={work} v={v} sub={sub} />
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

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {viewing.fileUrl && !versionGone ? (
                <a
                  href={viewing.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-accent"
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> {downloadLabel(viewing)}
                </a>
              ) : null}
            </div>

            {isSubmitter && !withdrawn ? (
              <div className="border-line bg-paper mt-5 flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
                <span className="mr-2 font-medium">You submitted this preprint.</span>
                <Link to={`/submit/new?version=${p.id}`} className="btn btn-secondary btn-sm">
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" /> Submit a new version
                </Link>
                <Link to={`/my/withdraw/${p.id}`} className="btn btn-ghost btn-sm">
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Request withdrawal
                </Link>
              </div>
            ) : null}

            {p.abstract ? <Abstract text={p.abstract} /> : null}

            {versionGone ? null : (
              <Manuscript
                p={p}
                viewing={viewing}
                shown={shownFor === key}
                onShow={() => setShownFor(key)}
              />
            )}
          </article>

          <aside className="space-y-3">
            <div className="card px-5 py-2">
              <dl>
                <MetaRow label="First posted">{formatDate(p.firstPostedAt)}</MetaRow>
                <MetaRow label="This version">
                  v{sub ? sub.label : p.version},{' '}
                  {formatDate(sub ? sub.postedAt : p.versionPostedAt)}
                </MetaRow>
                {shown ? (
                  <MetaRow label={shownBase ? 'DOI, this version' : 'DOI'}>
                    <DoiValue shown={shown} />
                  </MetaRow>
                ) : null}
                {shownBase ? (
                  <MetaRow label="DOI, all versions">
                    <DoiValue shown={shownBase} />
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
                <MetaRow label="Language">{p.language.toUpperCase()}</MetaRow>
              </dl>
              <UsageCounts p={work} />
            </div>
            <SubjectsAndKeywords p={p} />
            <VersionHistory
              p={work}
              shown={{ version: v.version, sub: sub?.revision ?? null }}
              dois={liveDois}
            />
            <Disclosures p={p} />
            <AuthorDetails p={p} />
            <CiteBox p={p} latest={work.version} />
            <ShareLinks p={p} />
          </aside>
        </div>
      </Page>
    </>
  )
}
