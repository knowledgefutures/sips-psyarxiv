/** Before you submit: what PsyArXiv accepts, what you'll need, and what happens next. */
import { CheckCircle2, Clock, FileText, Fingerprint, Scale, Users } from 'lucide-react'
import { Link } from 'react-router'

import { useMine } from '~/components/submit/api'
import { PageHeader, StateBadge } from '~/components/ui'
import { loginUrl, useAppContext } from '~/lib/context'

const NEEDS = [
  { icon: FileText, title: 'The manuscript', body: 'PDF preferred; Word, OpenDocument or Markdown also accepted, up to 50 MB. Include a title page with a contact email.' },
  { icon: Fingerprint, title: 'Your ORCID iD', body: 'Required for submitters. Moderators use ORCID records to confirm authorship. Free at orcid.org.' },
  { icon: Users, title: 'Co-author details', body: 'Names in manuscript order, and emails if you want them notified. Long lists can be pasted in one go.' },
  { icon: Scale, title: 'A license', body: 'CC BY 4.0 (reuse with credit) or CC0 (public domain). You keep the copyright either way.' },
]

export default function SubmitLanding() {
  const { data: ctx } = useAppContext()
  const signedIn = !!ctx?.user
  const mine = useMine()
  const drafts = signedIn
    ? (mine.data?.submissions ?? []).filter((s) => s.state === 'draft' || s.state === 'revisions_requested')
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
    <div className="page py-10">
      <PageHeader
        eyebrow="Submit"
        title="Share your research on PsyArXiv"
        subtitle="PsyArXiv is free to submit to and free to read. Every submission is checked by a volunteer moderator before it is posted."
        actions={start}
      />

      {drafts.length ? (
        <section className="card mb-8 p-5">
          <h2 className="text-lg">Continue where you left off</h2>
          <ul className="mt-3 divide-y divide-line">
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

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <section>
            <h2 className="text-2xl">What PsyArXiv accepts</h2>
            <ul className="mt-3 space-y-2 text-ink-soft">
              {[
                'Research in the psychological sciences, broadly: from neuroscience to social psychology, methods and metascience.',
                'Preprints before peer review, postprints of accepted articles (where the journal allows), and registered reports.',
                'Manuscripts in any language. Tell us the language so a moderator who reads it can review it.',
                'Not accepted: work outside the field, papers without a scholarly structure, or material you do not have the right to share.',
              ].map((t) => (
                <li key={t} className="flex gap-2">
                  <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-2xl">What you'll need</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {NEEDS.map(({ icon: Icon, title, body }) => (
                <div key={title} className="card p-4">
                  <Icon className="h-5 w-5 text-accent-500" aria-hidden="true" />
                  <h3 className="mt-2 text-lg">{title}</h3>
                  <p className="mt-1 text-sm text-ink-soft">{body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card p-5">
            <Clock className="h-5 w-5 text-brand-500" aria-hidden="true" />
            <h2 className="mt-2 text-xl">What happens next</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-soft">
              <li>A volunteer moderator checks that the details match the manuscript and that it is in scope.</li>
              <li>Most submissions are decided within 24–72 hours. Every author with an email is told the outcome.</li>
              <li>Accepted preprints are posted with a DOI. If something needs fixing, you'll get a clear request and can resubmit.</li>
            </ol>
            <Link to="/about/workflow" className="link mt-3 inline-block text-sm">
              How moderation works
            </Link>
          </div>
          <div className="card p-5 text-sm text-ink-soft">
            Need help with a submission? Email{' '}
            <a className="link" href="mailto:psyarxiv@improvingpsych.org">
              psyarxiv@improvingpsych.org
            </a>
            .
          </div>
          <div>{start}</div>
        </aside>
      </div>
    </div>
  )
}
