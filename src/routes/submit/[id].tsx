/**
 * The submission editor: six steps with a progress rail, saved as you go. A submission can be
 * edited as a draft and when revisions are requested (workflow `edit`); otherwise this shows
 * what was sent, read-only.
 */
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDot,
  MessageSquareText,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { errorMessage, useSubmission, useSubmissionWrite } from '~/components/submit/api'
import { AuthorsStep } from '~/components/submit/AuthorsStep'
import { DetailsStep } from '~/components/submit/DetailsStep'
import { FileStep } from '~/components/submit/FileStep'
import { ReviewStep } from '~/components/submit/ReviewStep'
import { StatementsStep } from '~/components/submit/StatementsStep'
import { SubjectsStep } from '~/components/submit/SubjectsStep'
import { ErrorNote, formatDate, Loading, StateBadge } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { loginUrl, useAppContext } from '~/lib/context'
import { EDITOR_STEPS, type EditorStep } from '~/shared/submission'
import { canTake, STATES } from '~/shared/workflow'

export default function SubmissionEditor() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: ctx } = useAppContext()
  const q = useSubmission(id)
  const write = useSubmissionWrite(id)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const { data: lic } = useQuery<{
    licenses: { id: string; shortName: string | null; name: string }[]
  }>({
    queryKey: ['licenses'],
    queryFn: () => apiGet('/api/v1/licenses'),
    staleTime: 10 * 60_000,
  })

  const step = (params.get('step') as EditorStep | null) ?? 'file'
  const stepIndex = Math.max(
    0,
    EDITOR_STEPS.findIndex((s) => s.key === step),
  )
  const goTo = (s: EditorStep) => {
    setParams({ step: s }, { replace: false })
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  if (ctx && !ctx.user) {
    return (
      <div className="page max-w-xl py-16">
        <h1 className="text-3xl">Sign in to continue</h1>
        <a href={loginUrl()} className="btn btn-primary mt-6">
          Sign in
        </a>
      </div>
    )
  }
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) {
    return (
      <div className="page max-w-xl py-16">
        <ErrorNote error={q.error ?? 'Not found'} />
        <Link to="/my" className="btn btn-secondary mt-4">
          Back to my preprints
        </Link>
      </div>
    )
  }

  const sub = q.data
  const editable = canTake('edit', sub.state)
  const missingSteps = new Set(sub.missing.map((m) => m.step))
  const saving =
    write.patch.isPending ||
    write.authors.isPending ||
    write.subjects.isPending ||
    write.transition.isPending
  const saveError = write.patch.error ?? write.subjects.error
  const save = (body: Record<string, unknown>) => write.patch.mutate(body)
  const license = lic?.licenses.find((l) => l.id === sub.licenseId)

  return (
    <div className="page py-8">
      <div className="mb-2 text-sm">
        <Link to="/my" className="link">
          My preprints
        </Link>
      </div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl break-words">{sub.title || 'Untitled submission'}</h1>
          <div className="text-muted mt-2 flex flex-wrap items-center gap-2 text-sm">
            <StateBadge state={sub.state} />
            {sub.preprint ? (
              <span>
                New version of{' '}
                <Link to={`/preprint/${sub.preprint.id}`} className="link">
                  {sub.preprint.title}
                </Link>
              </span>
            ) : null}
            <span>Started {formatDate(sub.createdAt)}</span>
          </div>
        </div>
        <div className="text-muted text-sm" role="status" aria-live="polite">
          {editable ? (saving ? 'Saving…' : saveError ? null : 'All changes saved') : null}
        </div>
      </div>

      {sub.state === 'revisions_requested' && sub.lastDecision ? (
        <div className="card mb-6 border-sky-300 bg-sky-50 p-5">
          <div className="flex items-center gap-2 font-semibold text-sky-900">
            <MessageSquareText className="h-5 w-5" aria-hidden="true" /> A moderator asked for
            revisions
          </div>
          {sub.lastDecision.message ? (
            <p className="text-ink mt-2 text-sm whitespace-pre-line">{sub.lastDecision.message}</p>
          ) : null}
          <p className="text-ink-soft mt-2 text-xs">
            Make the changes, then resubmit from the Review step. It returns to the queue with this
            history attached.
          </p>
        </div>
      ) : null}

      {!editable ? (
        <div className="card mb-6 flex items-start gap-3 p-4 text-sm">
          <CircleDot className="text-brand-600 mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <span className="text-ink font-medium">{STATES[sub.state].label}.</span>{' '}
            <span className="text-ink-soft">{STATES[sub.state].description}</span>{' '}
            <Link to={`/my/${sub.id}`} className="link">
              See its history
            </Link>
          </div>
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          className="card border-accent-400 bg-accent-50 text-accent-700 mb-4 flex items-center gap-2 px-4 py-2 text-sm"
        >
          <AlertCircle className="h-4 w-4" aria-hidden="true" /> {errorMessage(saveError)}
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Submission steps" className="min-w-0">
          <ol className="flex gap-1 overflow-x-auto lg:flex-col">
            {EDITOR_STEPS.map((s, i) => {
              const current = s.key === step
              const done = s.key !== 'review' && !missingSteps.has(s.key)
              return (
                <li key={s.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => goTo(s.key)}
                    aria-current={current ? 'step' : undefined}
                    className={`flex w-full items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-left text-sm transition ${
                      current
                        ? 'bg-brand-600 text-white'
                        : 'text-ink-soft hover:bg-brand-50 hover:text-ink'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                        current
                          ? 'border-white/60'
                          : done
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-line bg-surface'
                      }`}
                      aria-hidden="true"
                    >
                      {done && !current ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="font-medium">{s.label}</span>
                    <span className="sr-only">
                      {done ? '(complete)' : s.key === 'review' ? '' : '(needs attention)'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>

          {editable ? (
            <div className="mt-6 hidden lg:block">
              {confirmCancel ? (
                <div className="card p-3 text-sm">
                  <p className="text-ink">Cancel this submission?</p>
                  <p className="text-muted mt-1 text-xs">
                    It leaves moderation and can't be reopened. It was never public, so it does not
                    count as a withdrawal.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() =>
                        write.transition.mutate('cancel', {
                          onSuccess: () => navigate(`/my/${sub.id}`),
                        })
                      }
                    >
                      Cancel submission
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmCancel(false)}
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-muted"
                  onClick={() => setConfirmCancel(true)}
                >
                  Cancel submission…
                </button>
              )}
            </div>
          ) : null}
        </nav>

        <div className="min-w-0">
          <div className="card p-5 sm:p-7">
            {step === 'file' ? (
              <FileStep sub={sub} editable={editable} onUploaded={write.set} />
            ) : step === 'details' ? (
              <DetailsStep sub={sub} editable={editable} save={save} />
            ) : step === 'authors' ? (
              <AuthorsStep
                sub={sub}
                editable={editable}
                save={(list) => write.authors.mutate(list)}
                saving={write.authors.isPending}
                error={write.authors.error ? errorMessage(write.authors.error) : null}
              />
            ) : step === 'subjects' ? (
              <SubjectsStep
                sub={sub}
                editable={editable}
                save={(ids) => write.subjects.mutate(ids)}
                error={write.subjects.error ? errorMessage(write.subjects.error) : null}
              />
            ) : step === 'statements' ? (
              <StatementsStep sub={sub} editable={editable} save={save} />
            ) : (
              <ReviewStep
                sub={sub}
                goTo={goTo}
                licenseName={license ? (license.shortName ?? license.name) : null}
                submitting={write.transition.isPending}
                error={write.transition.error ? errorMessage(write.transition.error) : null}
                onSubmit={() =>
                  write.transition.mutate(
                    sub.state === 'revisions_requested' ? 'resubmit' : 'submit',
                    {
                      onSuccess: () => navigate(`/my/${sub.id}?submitted=1`),
                    },
                  )
                }
              />
            )}
          </div>

          <div className="mt-4 flex justify-between">
            {stepIndex > 0 ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => goTo(EDITOR_STEPS[stepIndex - 1]!.key)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />{' '}
                {EDITOR_STEPS[stepIndex - 1]!.label}
              </button>
            ) : (
              <span />
            )}
            {stepIndex < EDITOR_STEPS.length - 1 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => goTo(EDITOR_STEPS[stepIndex + 1]!.key)}
              >
                {EDITOR_STEPS[stepIndex + 1]!.label}{' '}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
