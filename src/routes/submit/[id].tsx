/**
 * The submission editor: seven steps with a progress rail, saved as you go. A submission can be
 * edited as a draft and when revisions are requested (workflow `edit`); otherwise this shows
 * what was sent, read-only.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { BackLink, PageLoading, SignInRequired, StatusPage } from '~/components/public/states'
import { errorMessage, useSubmission, useSubmissionWrite } from '~/components/submit/api'
import { AuthorsStep } from '~/components/submit/AuthorsStep'
import { DeclarationsStep } from '~/components/submit/DeclarationsStep'
import { DetailsStep } from '~/components/submit/DetailsStep'
import { FileStep } from '~/components/submit/FileStep'
import { ReviewStep } from '~/components/submit/ReviewStep'
import { StatementsStep } from '~/components/submit/StatementsStep'
import { SubjectsStep } from '~/components/submit/SubjectsStep'
import { ErrorNote, formatDate, Notice, Page, StateBadge } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'
import { useDocumentTitle } from '~/lib/title'
import { EDITOR_STEPS, type EditorStep } from '~/shared/submission'
import { canTake, STATES, TAKEN_BACK, wasTakenBack } from '~/shared/workflow'

export default function SubmissionEditor() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: ctx } = useAppContext()
  const q = useSubmission(id)
  const write = useSubmissionWrite(id)
  const qc = useQueryClient()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [authorsUnsaved, setAuthorsUnsaved] = useState(false)
  const visited = useVisitedSteps(id, (params.get('step') as EditorStep | null) ?? 'file')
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
  useDocumentTitle(q.data ? q.data.title || 'Untitled submission' : null)

  if (ctx && !ctx.user) {
    return <SignInRequired title="Sign in to continue" returnTo={`/submit/${id}`} />
  }
  if (q.isLoading) return <PageLoading label="Loading submission" variant="block" />
  if (q.error || !q.data) {
    return (
      <StatusPage
        title="Submission not found"
        error={q.error ?? 'This submission does not exist, or it is not yours.'}
        actions={
          <Link to="/my" className="btn btn-secondary">
            Back to my preprints
          </Link>
        }
      />
    )
  }

  const sub = q.data
  // A co-author who may only view sees it read-only.
  const editable = canTake('edit', sub.state) && sub.myRole !== 'view'
  const missingSteps = new Set(sub.missing.map((m) => m.step))
  // A fresh draft already satisfies Authors (the submitter is listed), so a step only shows as
  // complete once the author has opened it. Revisions start from a finished submission.
  const seen = (s: EditorStep) => sub.state !== 'draft' || visited.has(s)
  const saving =
    write.patch.isPending ||
    write.authors.isPending ||
    write.subjects.isPending ||
    write.transition.isPending
  // The error of the latest save only: a later save that worked clears an earlier failure.
  const lastSave =
    write.patch.submittedAt >= write.subjects.submittedAt ? write.patch : write.subjects
  const saveError = lastSave.error
  const save = (body: Record<string, unknown>) => write.patch.mutate(body)
  const license = lic?.licenses.find((l) => l.id === sub.licenseId)

  return (
    <Page>
      <BackLink to="/my">My preprints</BackLink>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl break-words">{sub.title || 'Untitled submission'}</h1>
          <div className="text-muted mt-2 flex flex-wrap items-center gap-2 text-sm">
            <StateBadge state={sub.state} />
            {sub.preprint ? (
              <span>
                Update of{' '}
                <Link to={`/preprint/${sub.preprint.id}`} className="link">
                  {sub.preprint.title}
                </Link>
              </span>
            ) : null}
            <span>Started {formatDate(sub.createdAt)}</span>
          </div>
        </div>
        <div className="text-muted text-sm" role="status" aria-live="polite">
          {editable
            ? saving
              ? 'Saving…'
              : saveError
                ? null
                : authorsUnsaved && step === 'authors'
                  ? 'Author changes not saved yet'
                  : 'All changes saved'
            : null}
        </div>
      </div>

      {sub.state === 'revisions_requested' && sub.lastDecision ? (
        <Notice tone="warning" title="A moderator asked for revisions" className="mb-6">
          {sub.lastDecision.message ? (
            <p className="whitespace-pre-line">{sub.lastDecision.message}</p>
          ) : null}
          <p className="mt-2 text-xs opacity-80">
            Make the requested changes, then resubmit from the Declarations step. The submission
            returns to the queue with this history attached.
          </p>
        </Notice>
      ) : null}

      {wasTakenBack(sub) ? (
        <Notice tone="warning" title={`${TAKEN_BACK.label}.`} className="mb-6">
          {TAKEN_BACK.description} Submit it from the Declarations step.
        </Notice>
      ) : null}

      {!editable ? (
        <Notice
          title={`${STATES[sub.state].label}.`}
          className="mb-6"
          action={
            <Link to={`/my/${sub.id}`} className="btn btn-secondary btn-sm">
              View history
            </Link>
          }
        >
          {STATES[sub.state].description}
        </Notice>
      ) : null}

      {saveError ? (
        <div className="mb-4">
          <ErrorNote error={saveError} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Submission steps" className="min-w-0">
          <ol className="flex gap-1 overflow-x-auto lg:flex-col">
            {EDITOR_STEPS.map((s, i) => {
              const current = s.key === step
              const done =
                s.key !== 'review' &&
                s.key !== 'declarations' &&
                !missingSteps.has(s.key) &&
                seen(s.key)
              return (
                <li key={s.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => goTo(s.key)}
                    aria-current={current ? 'step' : undefined}
                    className={`relative flex w-full items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-left text-sm transition ${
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
                      {done ? '(complete)' : missingSteps.has(s.key) ? '(needs attention)' : ''}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>

          {editable ? (
            <div className="mt-6 hidden lg:block">
              <CancelSubmission
                open={confirmCancel}
                setOpen={setConfirmCancel}
                onConfirm={() =>
                  write.transition.mutate('cancel', { onSuccess: () => navigate(`/my/${sub.id}`) })
                }
              />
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
                save={(list) => write.authors.mutateAsync(list)}
                saving={write.authors.isPending}
                error={write.authors.error ? errorMessage(write.authors.error) : null}
                onUnsavedChange={setAuthorsUnsaved}
              />
            ) : step === 'subjects' ? (
              <SubjectsStep
                sub={sub}
                editable={editable}
                save={(list) => write.subjects.mutate(list)}
                error={write.subjects.error ? errorMessage(write.subjects.error) : null}
              />
            ) : step === 'statements' ? (
              <StatementsStep sub={sub} editable={editable} save={save} />
            ) : step === 'review' ? (
              <ReviewStep
                sub={sub}
                goTo={goTo}
                licenseName={license ? (license.shortName ?? license.name) : null}
              />
            ) : (
              <DeclarationsStep
                sub={sub}
                goTo={goTo}
                submitting={write.transition.isPending}
                error={write.transition.error ? errorMessage(write.transition.error) : null}
                onSubmit={(declarations, turnstileToken) =>
                  write.transition.mutate(
                    {
                      action: sub.state === 'revisions_requested' ? 'resubmit' : 'submit',
                      turnstileToken,
                      declarations,
                    },
                    {
                      onSuccess: () => navigate(`/my/${sub.id}?submitted=1`),
                      // A wording changed since the page was loaded comes back to be read again.
                      onError: () => void qc.invalidateQueries({ queryKey: ['declarations'] }),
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

          {editable ? (
            <div className="mt-8 lg:hidden">
              <CancelSubmission
                open={confirmCancel}
                setOpen={setConfirmCancel}
                onConfirm={() =>
                  write.transition.mutate('cancel', { onSuccess: () => navigate(`/my/${sub.id}`) })
                }
              />
            </div>
          ) : null}
        </div>
      </div>
    </Page>
  )
}

/** "Cancel submission", confirmed inline (never a browser dialog). */
function CancelSubmission({
  open,
  setOpen,
  onConfirm,
}: {
  open: boolean
  setOpen: (v: boolean) => void
  onConfirm: () => void
}) {
  if (!open) {
    return (
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
        Cancel submission
      </button>
    )
  }
  return (
    <div className="card p-4 text-sm">
      <p className="text-ink font-medium">Cancel this submission?</p>
      <p className="text-muted mt-1 text-xs">
        It will be removed from moderation and cannot be reopened. It was never public, so it does
        not count as a withdrawal.
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-danger btn-sm" onClick={onConfirm}>
          Cancel submission
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Keep submission
        </button>
      </div>
    </div>
  )
}

/** The steps this browser has opened for a submission, remembered across visits. */
function useVisitedSteps(id: string, step: EditorStep): Set<EditorStep> {
  const key = `psyarxiv:submit-steps:${id}`
  const [visited, setVisited] = useState<Set<EditorStep>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as EditorStep[])
    } catch {
      return new Set()
    }
  })
  // Adjusted during render, like TextField's draft; only the storage write is an effect.
  if (!visited.has(step)) setVisited(new Set(visited).add(step))
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify([...visited]))
    } catch {
      // Not remembered; the steps still count for this visit.
    }
  }, [key, visited])
  return visited
}
