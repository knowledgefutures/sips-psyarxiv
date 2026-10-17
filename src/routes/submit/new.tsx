/**
 * Starts a submission and hands over to the editor. `?version=<preprintId>` starts a new
 * version of a published preprint, prefilled from the current one.
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { ErrorNote, Loading } from '~/components/ui'
import { api, ApiError } from '~/lib/api-client'
import { loginUrl, useAppContext } from '~/lib/context'
import type { SubmissionDetail } from '~/shared/submission'

export default function NewSubmission() {
  const { data: ctx } = useAppContext()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const version = params.get('version')
  const [error, setError] = useState<{ message: string; existing?: string } | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (!ctx?.user || started.current) return
    started.current = true
    api<SubmissionDetail>('/api/submissions', { method: 'POST', body: version ? { version } : {} })
      .then((s) => navigate(`/submit/${s.id}`, { replace: true }))
      .catch(async (err: unknown) => {
        setError({ message: err instanceof ApiError ? err.message : String(err) })
      })
  }, [ctx, version, navigate])

  if (ctx && !ctx.user) {
    return (
      <div className="page max-w-xl py-16">
        <h1 className="text-3xl">Sign in to submit</h1>
        <p className="text-ink-soft mt-2">
          PsyArXiv uses Knowledge Futures accounts. If you don't have one, you can create it on the
          next screen.
        </p>
        <a
          href={loginUrl(`/submit/new${version ? `?version=${encodeURIComponent(version)}` : ''}`)}
          className="btn btn-primary mt-6"
        >
          Sign in to continue
        </a>
      </div>
    )
  }
  if (error) {
    return (
      <div className="page max-w-xl py-16">
        <h1 className="mb-4 text-3xl">
          {version ? "Can't start a new version" : "Can't start a submission"}
        </h1>
        <ErrorNote error={error.message} />
        <div className="mt-4 flex gap-2">
          <Link to="/my" className="btn btn-secondary">
            My preprints
          </Link>
          {version ? (
            <Link to={`/preprint/${version}`} className="btn btn-ghost">
              Back to the preprint
            </Link>
          ) : null}
        </div>
      </div>
    )
  }
  return <Loading label={version ? 'Preparing your new version…' : 'Starting your submission…'} />
}
