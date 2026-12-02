/**
 * The last step (beta feedback #195): each declaration answered Yes or No, nothing preselected,
 * then Submit. Submit opens only when every one is Yes; a No says what to do instead. Answers are
 * never remembered: they are asked again on every submit and resubmit, and the Worker checks
 * them against the current wording (submissions/declarations.ts).
 */
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ErrorNote, formatDate, Loading, Notice } from '~/components/ui'
import { useAppContext } from '~/lib/context'
import { allConfirmed, type DeclarationAnswers } from '~/shared/declarations'
import type { EditorStep, SubmissionDetail } from '~/shared/submission'

import { useDeclarations } from './api'
import { StepIntro } from './fields'
import { Turnstile } from './Turnstile'

/** What to do when a statement can't be confirmed, by its position in the first wording. */
const IF_NO = [
  'Get the approval of every coauthor before submitting.',
  'Correct the author list or its order on the Authors step.',
  'Choose a license all coauthors agree to on the Statements step.',
  'Obtain ethics approval or exemption before posting this research.',
  'Submit only work you have the right to distribute.',
]
const IF_NO_DEFAULT = 'This must be true to submit to PsyArXiv.'

export function DeclarationsStep({
  sub,
  goTo,
  onSubmit,
  submitting,
  error,
}: {
  sub: SubmissionDetail
  goTo: (step: EditorStep) => void
  onSubmit: (declarations: DeclarationAnswers, turnstileToken: string | null) => void
  submitting: boolean
  error: string | null
}) {
  const resubmit = sub.state === 'revisions_requested'
  const editable = sub.state === 'draft' || resubmit
  const q = useDeclarations(editable)
  const siteKey = useAppContext().data?.turnstileSiteKey ?? null
  const [token, setToken] = useState<string | null>(null)
  const [answers, setAnswers] = useState<(boolean | null)[]>([])
  // A new wording (another admin saved one while this page was open) is answered afresh.
  const [answeredSet, setAnsweredSet] = useState<string | null>(null)
  if (q.data && q.data.id !== answeredSet) {
    setAnsweredSet(q.data.id)
    setAnswers(q.data.statements.map(() => null))
  }

  if (!editable) {
    return (
      <div>
        <StepIntro title="Declarations">
          {sub.declaredAt
            ? `Confirmed on ${formatDate(sub.declaredAt, true)}, when this was submitted.`
            : 'Declarations are confirmed when submitting.'}
        </StepIntro>
      </div>
    )
  }

  const set = q.data
  const needsCheck = !!siteKey && !resubmit
  const confirmed = !!set && allConfirmed(set, answers)
  const ready = sub.missing.length === 0 && confirmed && (!needsCheck || !!token)

  return (
    <div>
      <StepIntro title="Declarations">
        Confirm each statement for this submission. They are asked every time you submit or
        resubmit. See also the{' '}
        <Link to="/terms" className="link">
          terms of use
        </Link>{' '}
        and the{' '}
        <Link to="/privacy" className="link">
          privacy policy
        </Link>
        .
      </StepIntro>

      {sub.missing.length ? (
        <Notice
          tone="warning"
          title={`${sub.missing.length} item${sub.missing.length === 1 ? '' : 's'} outstanding`}
          className="mb-6"
          action={
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => goTo('review')}
            >
              Back to Review
            </button>
          }
        >
          Fix the items listed on the Review step before submitting.
        </Notice>
      ) : null}

      {q.isLoading ? (
        <Loading label="Loading the declarations" rows={5} />
      ) : q.error || !set ? (
        <ErrorNote error={q.error ?? 'The declarations could not be loaded.'} />
      ) : (
        <ol className="space-y-3">
          {set.statements.map((text, i) => {
            const name = `declaration-${i}`
            const a = answers[i]
            return (
              <li key={`${set.id}-${i}`}>
                <fieldset className="card p-4">
                  <legend className="text-ink float-left w-full text-sm leading-relaxed">
                    <span className="text-muted mr-1 tabular-nums">{i + 1}.</span>
                    {text}
                  </legend>
                  <div className="clear-both flex gap-4 pt-3">
                    {(
                      [
                        [true, 'Yes'],
                        [false, 'No'],
                      ] as const
                    ).map(([v, label]) => (
                      <label
                        key={label}
                        className="text-ink inline-flex items-center gap-2 text-sm font-medium"
                      >
                        <input
                          type="radio"
                          name={name}
                          id={`${name}-${label.toLowerCase()}`}
                          checked={a === v}
                          onChange={() => setAnswers(answers.map((x, j) => (j === i ? v : x)))}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {a === false ? (
                    <p className="text-accent-700 mt-2 text-sm" role="status">
                      {set.version === 1 ? (IF_NO[i] ?? IF_NO_DEFAULT) : IF_NO_DEFAULT} You can
                      submit once every statement is true.
                    </p>
                  ) : null}
                </fieldset>
              </li>
            )
          })}
        </ol>
      )}

      <div className="mt-6 flex flex-col items-start gap-2">
        {confirmed ? (
          <p className="flex items-center gap-2 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> All statements confirmed.
          </p>
        ) : null}
        {needsCheck && sub.missing.length === 0 && confirmed ? (
          <Turnstile siteKey={siteKey} onToken={setToken} />
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          disabled={!ready || submitting || !set}
          onClick={() =>
            set && onSubmit({ setId: set.id, answers: answers.map((x) => x === true) }, token)
          }
        >
          {submitting
            ? 'Submitting…'
            : resubmit
              ? 'Resubmit for moderation'
              : 'Submit for moderation'}
        </button>
        <p className="text-muted text-xs">
          Every author will receive a confirmation. Most submissions receive a decision within 24–72
          hours.
        </p>
        {error ? (
          <p role="alert" className="text-accent-700 text-sm">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
