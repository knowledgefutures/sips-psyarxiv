/**
 * The DOI card at the top of a version page's sidebar: the DOI `sideBoxDoi` picks (on an older
 * version or an earlier file, a link to the latest instead) and the journal article's DOI, each
 * with a copy button. Shown only when it has something to show.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { DoiValue } from '~/components/DoiValue'
import { doiUrl, type PreprintRecord } from '~/lib/catalog'
import type { ShownDoi, SideBoxDoi } from '~/shared/dois'
import { preprintPath } from '~/shared/preprint-urls'

/** Copies a DOI's full address, says "Copied" for a moment, and announces it. */
function CopyDoi({ doi }: { doi: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <span className="flex items-center gap-1">
      <span aria-live="polite" className="text-brand-700 text-xs font-medium">
        {copied ? 'Copied' : ''}
      </span>
      <button
        type="button"
        aria-label="Copy DOI"
        title="Copy DOI"
        className="text-muted hover:border-brand-100 hover:bg-surface hover:text-brand-600 focus-visible:border-brand-100 focus-visible:text-brand-600 -my-1 -mr-1 inline-grid h-[26px] w-[26px] place-items-center rounded-md border border-transparent"
        onClick={() => {
          navigator.clipboard?.writeText(doiUrl(doi)).then(
            () => setCopied(true),
            () => {},
          )
        }}
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </span>
  )
}

/** One entry: a small label with the copy button beside it, the DOI under it at full width. */
function Entry({ label, shown }: { label: string; shown: NonNullable<ShownDoi> }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-2">
      <dt className="text-muted text-[13px] font-semibold tracking-[0.06em] uppercase">{label}</dt>
      <dd className="col-start-2 row-start-1">
        {shown.kind === 'pending' ? null : <CopyDoi doi={shown.doi} />}
      </dd>
      <dd className="col-span-2 text-[15px] leading-snug">
        <DoiValue shown={shown} />
      </dd>
    </div>
  )
}

export function DoiCard({
  p,
  doi,
  publicationDoi,
}: {
  p: Pick<PreprintRecord, 'id' | 'version'>
  doi: SideBoxDoi
  publicationDoi: string | null
}) {
  const entries: ReactNode[] = []
  if (doi?.kind === 'doi') entries.push(<Entry key="doi" label="DOI" shown={doi.shown} />)
  if (doi?.kind === 'latest')
    entries.push(
      <div
        key="latest"
        className="border-brand-100 bg-brand-50 rounded-[10px] border px-3 py-2.5 text-[15px]"
      >
        <dt className="sr-only">Latest version</dt>
        <dd>
          <Link to={preprintPath(p.id, p.version)} className="link font-semibold">
            Go to the latest version (version {p.version})
          </Link>
          {doi.own ? (
            <p className="text-muted mt-0.5 text-sm">This version&apos;s DOI is under Versions.</p>
          ) : null}
        </dd>
      </div>,
    )
  if (publicationDoi)
    entries.push(
      <Entry
        key="journal"
        label="Published in a journal"
        shown={{ kind: 'real', doi: publicationDoi }}
      />,
    )
  if (!entries.length) return null
  return (
    <div className="card py-3.5 pr-3.5 pl-5">
      <dl className="divide-line grid gap-3 divide-y [&>*:not(:first-child)]:pt-3">{entries}</dl>
    </div>
  )
}
