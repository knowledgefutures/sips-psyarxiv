/** Before you submit: what PsyArXiv accepts, what you'll need, and what happens next. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { useMine } from '~/components/submit/api'
import { Page, PageHeader, StateBadge } from '~/components/ui'
import { loginUrl, useAppContext } from '~/lib/context'

const CC_BY = 'https://creativecommons.org/licenses/by/4.0/'
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/'

const NEEDS: { title: string; body: ReactNode }[] = [
  {
    title: 'The manuscript',
    body: 'PDF preferred; Word (.docx) and Markdown are also accepted, up to 50 MB. Older .doc files can be saved as .docx from Word. Include a title page with a contact email, the title, and the authors and their affiliations.',
  },
  {
    title: 'Your ORCID iD',
    body: (
      <>
        Required for submitters. Moderators use ORCID records to confirm authorship. Registration is
        free at{' '}
        <a className="link" href="https://orcid.org" target="_blank" rel="noreferrer">
          orcid.org
        </a>
        .
      </>
    ),
  },
  {
    title: 'Co-author details',
    body: 'Names in manuscript order, with an email address for each author. Long author lists can be pasted in a single step.',
  },
  {
    title: 'A license',
    body: (
      <>
        <a className="link" href={CC_BY} target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>{' '}
        (reuse with credit; you keep the copyright) or{' '}
        <a className="link" href={CC0} target="_blank" rel="noreferrer">
          CC0
        </a>{' '}
        (you waive copyright and dedicate the work to the public domain).
      </>
    ),
  },
  {
    title: 'Open science statements',
    body: 'Whether the data are available, whether the study was preregistered, and whether the materials or code are available, with links to each where they are; and any conflicts of interest.',
  },
]

export default function SubmitLanding() {
  const { data: ctx } = useAppContext()
  const signedIn = !!ctx?.user
  const mine = useMine()
  const drafts = signedIn
    ? (mine.data?.submissions ?? []).filter(
        (s) => s.state === 'draft' || s.state === 'revisions_requested',
      )
    : []

  const start = signedIn ? (
    <Link to="/submit/new" className="btn btn-accent">
      Start a submission
    </Link>
  ) : (
    <a href={loginUrl('/submit/new')} className="btn btn-accent">
      Sign in to submit
    </a>
  )

  return (
    <Page>
      <PageHeader
        title="Submit to PsyArXiv"
        subtitle="All submissions are reviewed by a volunteer moderator before they are posted."
      />
      <div className="mb-8 flex flex-wrap gap-2">
        {start}
        {signedIn ? (
          <Link to="/my" className="btn btn-secondary">
            My preprints
          </Link>
        ) : null}
      </div>

      {drafts.length ? (
        <section className="card mb-8 p-5">
          <h2 className="text-lg">Submissions in progress</h2>
          <ul className="divide-line mt-3 divide-y">
            {drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
                <Link to={`/submit/${d.id}`} className="link font-medium">
                  {d.title || 'Untitled submission'}
                </Link>
                <StateBadge state={d.state} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <section>
            <h2 className="text-2xl">What PsyArXiv accepts</h2>
            <ul className="text-ink-soft mt-3 list-disc space-y-2 pl-5">
              {[
                'Research in psychology, broadly defined, including cognitive neuroscience, methods, and metascience.',
                'Preprints before peer review, author-accepted versions or postprints of accepted articles (where the journal allows), and registered reports at all stages.',
                'Manuscripts in any language. Please state the language. We will try to find a moderator who reads it; otherwise, moderators use translation tools.',
              ].map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <h3 className="mt-6 text-lg">Not accepted</h3>
            <ul className="text-ink-soft mt-2 list-disc space-y-2 pl-5">
              {[
                'Work outside the field, or work already shared on another preprint server.',
                'Papers without a scholarly structure, or student coursework.',
                'Analysis of primary or secondary data without a responsible institutional review board.',
                'Material you do not have the right to share, such as publisher typeset versions of manuscripts.',
              ].map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-2xl">What you will need</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {NEEDS.map(({ title, body }) => (
                <div key={title} className="card p-5">
                  <h3 className="text-lg">{title}</h3>
                  <p className="text-ink-soft mt-1 text-sm">{body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card p-5">
            <h2 className="text-xl">What happens next</h2>
            <ol className="text-ink-soft mt-3 list-decimal space-y-2 pl-5 text-sm">
              <li>
                A volunteer moderator checks that the details match the manuscript and that it is in
                scope.
              </li>
              <li>
                Most submissions receive a decision within 24–72 hours. Authors with an email
                address on the submission are notified of the outcome.
              </li>
              <li>
                Accepted preprints are posted with a DOI. If changes are needed, the moderator
                describes them and you can resubmit.
              </li>
            </ol>
            <Link to="/about/workflow" className="link mt-3 inline-block text-sm">
              How moderation works
            </Link>
          </div>
          <div className="card text-ink-soft p-5 text-sm">
            For help with a submission, email{' '}
            <a className="link" href="mailto:psyarxiv@improvingpsych.org">
              psyarxiv@improvingpsych.org
            </a>
            .
          </div>
        </aside>
      </div>
    </Page>
  )
}
