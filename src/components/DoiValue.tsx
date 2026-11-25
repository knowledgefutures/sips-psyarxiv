/**
 * A version's or a preprint's DOI as a reader sees it, always written out in full
 * (`https://doi.org/…`, as Crossref asks): once it is real, a link; a test DOI as plain text
 * with a label, since it does not resolve; or a note that it is being registered.
 */
import { doiUrl } from '~/lib/catalog'
import type { ShownDoi } from '~/shared/dois'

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
      <a
        href={doiUrl(shown.doi)}
        target="_blank"
        rel="noreferrer"
        className={`link break-all ${className}`}
      >
        {doiUrl(shown.doi)}
      </a>
    )
  }
  if (shown.kind === 'test') {
    return (
      <span className={className}>
        <span className="break-all">{doiUrl(shown.doi)}</span>{' '}
        <span className="badge border-line bg-surface text-ink-soft whitespace-nowrap">
          Test DOI, does not resolve
        </span>
      </span>
    )
  }
  return <span className={`text-muted ${className}`}>{pending}</span>
}
