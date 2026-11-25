/**
 * A version's or a preprint's DOI as a reader sees it, always written out in full
 * (`https://doi.org/…`, as Crossref asks): once it is real, a link; a test DOI as plain text
 * with a label, since it does not resolve; or a note that it is being registered.
 */
import { doiUrl } from '~/lib/catalog'
import type { ShownDoi } from '~/shared/dois'

/**
 * A DOI's address that may break only after `https://doi.org/`, never inside the DOI, unless
 * the DOI alone is longer than the line. The DOI is an inline block that keeps the link's
 * underline (decorations do not reach into inline blocks by themselves).
 */
export function DoiText({ doi }: { doi: string }) {
  return (
    <>
      https://doi.org/
      <wbr />
      <span className="inline-block max-w-full [overflow-wrap:anywhere] [text-decoration:inherit]">
        {doi}
      </span>
    </>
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
        <DoiText doi={shown.doi} />
        <span className="mt-1 block">
          <span className="badge border-line bg-surface text-ink-soft whitespace-nowrap">
            Test DOI, does not resolve
          </span>
        </span>
      </span>
    )
  }
  return <span className={`text-muted ${className}`}>{pending}</span>
}
