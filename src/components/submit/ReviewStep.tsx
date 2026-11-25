/**
 * Step 6: the same requirement list the Worker enforces (src/shared/submission.ts), each item
 * linking to the step that fixes it; a summary of what moderators will see; and Submit.
 */
import { CheckCircle2, Circle } from 'lucide-react'
import { useState } from 'react'

import { connectUrl, useAppContext } from '~/lib/context'
import { languageName, type EditorStep, type SubmissionDetail } from '~/shared/submission'

import { StepIntro } from './fields'
import { Turnstile } from './Turnstile'

const ASSERTION_LABEL: Record<string, string> = {
  available: 'Available',
  no: 'Not available',
  not_applicable: 'Not applicable',
}

export function ReviewStep({
  sub,
  goTo,
  onSubmit,
  submitting,
  error,
  licenseName,
}: {
  sub: SubmissionDetail
  goTo: (step: EditorStep) => void
  /** The Turnstile token, when the site uses Turnstile (#152). */
  onSubmit: (turnstileToken: string | null) => void
  submitting: boolean
  error: string | null
  licenseName: string | null
}) {
  const resubmit = sub.state === 'revisions_requested'
  const siteKey = useAppContext().data?.turnstileSiteKey ?? null
  const [token, setToken] = useState<string | null>(null)
  // A first submission passes the Turnstile check first, when the site has it (#152).
  const needsCheck = !!siteKey && !resubmit
  const ready = sub.missing.length === 0 && (!needsCheck || !!token)
  const editable = sub.state === 'draft' || resubmit

  return (
    <div>
      <StepIntro title="Review and submit">
        {editable
          ? 'Review the details below. Once submitted, the submission cannot be edited while a moderator reviews it.'
          : 'This is what the moderators received.'}
      </StepIntro>

      {editable ? (
        <section aria-labelledby="req-h" className="card mb-6 p-5">
          <h3 id="req-h" className="text-lg">
            {ready
              ? 'Ready to submit'
              : `${sub.missing.length} item${sub.missing.length === 1 ? '' : 's'} outstanding`}
          </h3>
          {ready ? (
            <p className="mt-1 flex items-center gap-2 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> All required information is
              complete.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {sub.missing.map((m) => (
                <li key={m.key} className="flex items-center gap-2 text-sm">
                  <Circle className="text-accent-500 h-4 w-4 shrink-0" aria-hidden="true" />
                  {m.key === 'orcid' ? (
                    <a href={connectUrl('orcid')} className="link">
                      {m.label}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn-link text-left"
                      onClick={() => goTo(m.step)}
                    >
                      {m.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <dl className="card divide-line divide-y text-sm">
        {(
          [
            ['Title', sub.title || '–', 'details'],
            [
              'Version',
              sub.preprint
                ? `Version ${sub.preprint.currentVersion + 1} of ${sub.preprint.id}`
                : 'New preprint',
              null,
            ],
            ['Manuscript', sub.file?.name ?? '–', 'file'],
            ['Authors', sub.authors.map((a) => a.name).join(', ') || '–', 'authors'],
            ['Subjects', sub.subjects.map((s) => s.name).join(', ') || '–', 'subjects'],
            ['Language', languageName(sub.language), 'details'],
            ['Keywords', sub.tags.join(', ') || '–', 'details'],
            [
              'Conflict of interest',
              sub.hasCoi == null ? '–' : sub.hasCoi ? `Yes: ${sub.coiStatement ?? ''}` : 'None',
              'statements',
            ],
            [
              'Data',
              sub.dataStatus
                ? `${ASSERTION_LABEL[sub.dataStatus]}${sub.dataLinks.length ? ` · ${sub.dataLinks.join(', ')}` : ''}`
                : '–',
              'statements',
            ],
            [
              'Preregistration',
              sub.preregStatus
                ? `${ASSERTION_LABEL[sub.preregStatus]}${sub.preregLinks.length ? ` · ${sub.preregLinks.join(', ')}` : ''}`
                : '–',
              'statements',
            ],
            [
              'Materials',
              sub.materialsStatus
                ? `${ASSERTION_LABEL[sub.materialsStatus]}${sub.materialsLinks.length ? ` · ${sub.materialsLinks.join(', ')}` : ''}`
                : 'Not stated',
              'statements',
            ],
            ...((sub.supplementLinks ?? []).length
              ? [
                  [
                    'Supplementary material',
                    (sub.supplementLinks ?? []).map((l) => `${l.label}: ${l.url}`).join(', '),
                    'statements',
                  ] as const,
                ]
              : []),
            ['License', licenseName ?? '–', 'statements'],
            ...(sub.publicationDoi
              ? [['Journal article DOI', sub.publicationDoi, 'details'] as const]
              : []),
            ...(sub.changeNote ? [['What changed', sub.changeNote, 'details'] as const] : []),
          ] as const
        ).map(([k, v, step]) => (
          <div
            key={k}
            className="grid gap-1 px-4 py-2.5 sm:grid-cols-[11rem_1fr_auto] sm:items-baseline"
          >
            <dt className="text-ink font-medium">{k}</dt>
            <dd className="text-ink-soft break-words">{v}</dd>
            {editable && step ? (
              <button
                type="button"
                className="btn-link justify-self-start text-xs"
                onClick={() => goTo(step)}
                aria-label={`Edit ${k}`}
              >
                Edit
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </dl>

      {sub.abstract ? (
        <details className="card mt-4 p-4 text-sm">
          <summary className="text-ink cursor-pointer font-medium">Abstract</summary>
          <p className="text-ink-soft mt-2 whitespace-pre-line">{sub.abstract}</p>
        </details>
      ) : null}

      {editable ? (
        <div className="mt-6 flex flex-col items-start gap-2">
          {needsCheck && sub.missing.length === 0 ? (
            <Turnstile siteKey={siteKey} onToken={setToken} />
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready || submitting}
            onClick={() => onSubmit(token)}
          >
            {submitting
              ? 'Submitting…'
              : resubmit
                ? 'Resubmit for moderation'
                : 'Submit for moderation'}
          </button>
          <p className="text-muted text-xs">
            Authors with an email address will receive a confirmation. Most submissions receive a
            decision within 24–72 hours.
          </p>
          {error ? (
            <p role="alert" className="text-accent-700 text-sm">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
