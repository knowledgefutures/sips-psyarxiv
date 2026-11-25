/**
 * A version's or a preprint's DOI as a reader sees it, always written out in full
 * (`https://doi.org/…`, as Crossref asks): once it is real, a link; a test DOI as plain text
 * with a label, since it does not resolve; or a note that it is being registered.
 */
import { Fragment } from 'react'

import { doiUrl } from '~/lib/catalog'
import type { ShownDoi } from '~/shared/dois'

/**
 * A DOI's address that wraps after a slash rather than mid-name (`…/osf.io/` then `cn59h_v2`);
 * only a part too long for the line on its own breaks inside.
 */
export function DoiText({ doi }: { doi: string }) {
  const parts = doiUrl(doi).split(/(?<=\/)(?!\/)/)
  return (
    <span className="break-words">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </span>
  )
}

export function DoiValue({
  shown,
  pending = 'Being registered',
  className = '',
}: {
  shown: NonNullable<ShownDoi>
  /** The words for a DOI on its way. */
  pending?: string
  className?: string
}) {
  if (shown.kind === 'real') {
    return (
      <a href={doiUrl(shown.doi)} target="_blank" rel="noreferrer" className={`link ${className}`}>
        <DoiText doi={shown.doi} />
      </a>
    )
  }
  if (shown.kind === 'test') {
    return (
      <span className={className}>
        <DoiText doi={shown.doi} />{' '}
        <span className="badge border-line bg-surface text-ink-soft whitespace-nowrap">
          Test DOI, does not resolve
        </span>
      </span>
    )
  }
  return <span className={`text-muted ${className}`}>{pending}</span>
}
