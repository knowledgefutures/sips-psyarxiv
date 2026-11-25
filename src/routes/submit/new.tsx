/**
 * Starts a submission and hands over to the editor. `?version=<preprintId>` starts a new
 * version of a published preprint, prefilled from the current one; with `&correction=1` it keeps
 * the current manuscript too, for correcting the details (#76, #134).
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { PageLoading, SignInRequired, StatusPage } from '~/components/public/states'
import { api, ApiError } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'
import type { SubmissionDetail } from '~/shared/submission'

export default function NewSubmission() {
  const { data: ctx } = useAppContext()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const version = params.get('version')
  const correction = !!version && params.get('correction') === '1'
  const [error, setError] = useState<{ message: string; existing?: string } | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (!ctx?.user || started.current) return
    started.current = true
    api<SubmissionDetail>('/api/submissions', {
      method: 'POST',
      body: version ? { version, ...(correction ? { correction } : {}) } : {},
    })
      .then((s) => navigate(`/submit/${s.id}`, { replace: true }))
      .catch(async (err: unknown) => {
        setError({ message: err instanceof ApiError ? err.message : String(err) })
      })
  }, [ctx, version, correction, navigate])

  if (ctx && !ctx.user) {
    return (
      <SignInRequired
        title="Sign in to submit"
        returnTo={`/submit/new${version ? `?version=${encodeURIComponent(version)}${correction ? '&correction=1' : ''}` : ''}`}
      />
    )
  }
  if (error) {
    return (
      <StatusPage
        title={version ? 'Unable to start a new version' : 'Unable to start a submission'}
        error={error.message}
        actions={
          <>
            <Link to="/my" className="btn btn-secondary">
              My preprints
            </Link>
            {version ? (
              <Link to={`/preprint/${version}`} className="btn btn-ghost">
                Back to the preprint
              </Link>
            ) : null}
          </>
        }
      />
    )
  }
  return (
    <PageLoading
      label={version ? 'Preparing your new version' : 'Starting your submission'}
      variant="block"
    />
  )
}
