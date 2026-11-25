/**
 * The result of the last decision, carried in the navigation state to the next submission (or
 * the queue): what was decided and, after an accept, the new version's DOI as it registers.
 * Passive, so the keyboard flow to the next submission goes on underneath it.
 */
import { Link } from 'react-router'

import { Notice } from '~/components/ui'
import { doiUrl } from '~/lib/catalog'
import { useDoiStatus } from '~/lib/dois'
import { preprintPath } from '~/shared/preprint-urls'

export interface DecisionResult {
  notice: string
  published?: { preprintId: string; version: number } | null
}

export function DecisionNotice({
  result,
  className = '',
}: {
  result: DecisionResult
  className?: string
}) {
  return (
    <Notice tone="success" className={className}>
      {result.notice}
      {result.published ? <PublishedDoi {...result.published} /> : null}
    </Notice>
  )
}

function PublishedDoi({ preprintId, version }: { preprintId: string; version: number }) {
  const { data } = useDoiStatus(preprintId)
  const s = data?.versions.find((v) => v.version === version)
  return (
    <span className="mt-0.5 block">
      Published as{' '}
      <Link to={preprintPath(preprintId, version)} className="link">
        {preprintId} v{version}
      </Link>
      .{' '}
      {s?.state === 'registered' && s.doi ? (
        s.test ? (
          <>
            Test DOI <span className="font-mono break-all">{doiUrl(s.doi)}</span> registered (it
            does not resolve).
          </>
        ) : (
          <>
            DOI{' '}
            <a
              href={doiUrl(s.doi)}
              target="_blank"
              rel="noreferrer"
              className="link font-mono break-all"
            >
              {doiUrl(s.doi)}
            </a>{' '}
            registered.
          </>
        )
      ) : s?.state === 'failed' ? (
        <>
          The DOI was refused:{' '}
          <Link to={`/staff/preprints/${preprintId}#pp-dois`} className="link">
            see why
          </Link>
          .
        </>
      ) : (
        'DOI being registered.'
      )}
    </span>
  )
}
