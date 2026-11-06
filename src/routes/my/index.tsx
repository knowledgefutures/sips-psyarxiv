/**
 * My preprints: submissions grouped by what they need from you, and published preprints with
 * their author actions (new version, request withdrawal, the journal article's DOI).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FilePlus2, GitBranchPlus, Undo2 } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { SignInRequired } from '~/components/public/states'
import { useMine } from '~/components/submit/api'
import {
  Empty,
  ErrorNote,
  formatDate,
  Loading,
  Page,
  PageHeader,
  StateBadge,
} from '~/components/ui'
import { api } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'
import type { MyPreprintRow, MySubmissionRow, OsfClaimNotice } from '~/shared/submission'

const GROUPS: { title: string; hint: string; states: MySubmissionRow['state'][] }[] = [
  {
    title: 'Needs your attention',
    hint: 'A moderator asked for changes.',
    states: ['revisions_requested'],
  },
  {
    title: 'Awaiting moderation',
    hint: 'Usually decided within 24–72 hours.',
    states: ['pending'],
  },
  { title: 'Drafts', hint: 'Only you can see these.', states: ['draft'] },
  { title: 'Decided', hint: '', states: ['accepted', 'rejected', 'declined', 'canceled'] },
]

/** A submission from OSF's history: shown for the record, with nothing to open or edit. */
function OsfSubmissionItem({ s }: { s: MySubmissionRow }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ink font-serif text-lg">{s.title || 'Untitled submission'}</span>
        <StateBadge state={s.state} />
        <span className="badge border-line text-muted">On OSF</span>
      </div>
      <div className="text-muted mt-1 text-xs">
        {s.submittedAt ? `Submitted ${formatDate(s.submittedAt)}` : ''}
        {s.decidedAt ? ` · Decided ${formatDate(s.decidedAt)}` : ''}
      </div>
    </li>
  )
}

function SubmissionItem({ s }: { s: MySubmissionRow }) {
  if (s.source === 'osf') return <OsfSubmissionItem s={s} />
  const editable = s.state === 'draft' || s.state === 'revisions_requested'
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={editable ? `/submit/${s.id}` : `/my/${s.id}`}
          className="link text-ink font-serif text-lg no-underline hover:underline"
        >
          {s.title || 'Untitled submission'}
        </Link>
        <StateBadge state={s.state} />
        {s.version && s.version > 1 ? (
          <span className="badge border-line text-muted">Version {s.version}</span>
        ) : null}
      </div>
      <div className="text-muted mt-1 text-xs">
        {s.submittedAt
          ? `Submitted ${formatDate(s.submittedAt)}`
          : `Started ${formatDate(s.createdAt)}`}
        {s.decidedAt ? ` · Decided ${formatDate(s.decidedAt)}` : ''}
      </div>
      {s.lastMessage?.message ? (
        <p className="text-ink-soft mt-2 line-clamp-2 max-w-3xl text-sm">
          “{s.lastMessage.message}”
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {editable ? (
          <Link to={`/submit/${s.id}`} className="btn btn-primary btn-sm">
            {s.state === 'revisions_requested' ? 'Revise and resubmit' : 'Continue editing'}
          </Link>
        ) : null}
        <Link to={`/my/${s.id}`} className="btn btn-ghost btn-sm">
          History
        </Link>
        {s.state === 'accepted' && s.preprintId ? (
          <Link to={`/preprint/${s.preprintId}`} className="btn btn-ghost btn-sm">
            View preprint
          </Link>
        ) : null}
      </div>
    </li>
  )
}

function PreprintItem({ p }: { p: MyPreprintRow }) {
  const pendingWithdrawal = p.withdrawal?.state === 'pending'
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={`/preprint/${p.id}`}
          className="link text-ink font-serif text-lg no-underline hover:underline"
        >
          {p.title}
        </Link>
        {p.state === 'withdrawn' ? (
          <span className="badge border-accent-400 bg-accent-50 text-accent-700">Withdrawn</span>
        ) : (
          <span className="badge border-emerald-300 bg-emerald-50 text-emerald-900">Posted</span>
        )}
        <span className="badge border-line text-muted">Version {p.currentVersion}</span>
      </div>
      <div className="text-muted mt-1 text-xs">
        First posted {formatDate(p.firstPostedAt)}
        {p.currentVersion > 1
          ? ` · Version ${p.currentVersion} posted ${formatDate(p.versionPostedAt)}`
          : ''}
        {p.doi ? ` · DOI ${p.doi}` : ''}
      </div>
      {p.state === 'published' ? <PublicationDoi p={p} /> : null}
      {pendingWithdrawal ? (
        <p className="text-ink-soft mt-2 text-sm">
          Withdrawal requested {formatDate(p.withdrawal!.createdAt)}, awaiting a moderator.{' '}
          <Link to={`/my/withdraw/${p.id}?request=${p.withdrawal!.id}`} className="link">
            View request
          </Link>
        </p>
      ) : null}
      {p.state === 'published' ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {p.openSubmissionId ? (
            <Link to={`/submit/${p.openSubmissionId}`} className="btn btn-secondary btn-sm">
              <GitBranchPlus className="h-3.5 w-3.5" aria-hidden="true" /> New version in progress
            </Link>
          ) : (
            <Link to={`/submit/new?version=${p.id}`} className="btn btn-secondary btn-sm">
              <GitBranchPlus className="h-3.5 w-3.5" aria-hidden="true" /> Submit a new version
            </Link>
          )}
          {!pendingWithdrawal ? (
            <Link to={`/my/withdraw/${p.id}`} className="btn btn-ghost btn-sm">
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Request withdrawal
            </Link>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/**
 * The DOI of the journal article a preprint became. The submitter adds or changes it here,
 * without moderation; it shows on the preprint page and in the API.
 */
function PublicationDoi({ p }: { p: MyPreprintRow }) {
  const qc = useQueryClient()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(p.publicationDoi ?? '')
  const save = useMutation({
    mutationFn: (doi: string | null) =>
      api(`/api/submissions/preprints/${p.id}/publication-doi`, {
        method: 'PUT',
        body: { publicationDoi: doi },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['my-submissions'] })
      setEditing(false)
    },
  })

  if (!editing) {
    return (
      <p className="text-ink-soft mt-2 text-sm">
        {p.publicationDoi ? (
          <>
            Published as{' '}
            <a className="link" href={doiUrl(p.publicationDoi)} target="_blank" rel="noreferrer">
              {p.publicationDoi}
            </a>{' '}
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setValue(p.publicationDoi ?? '')
                setEditing(true)
              }}
            >
              Change<span className="sr-only"> the journal article DOI</span>
            </button>
          </>
        ) : (
          <button type="button" className="btn-link" onClick={() => setEditing(true)}>
            Published in a journal? Add the article's DOI
          </button>
        )}
      </p>
    )
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(value.trim() || null)
      }}
    >
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor={id} className="label">
          Journal article DOI
        </label>
        <input
          id={id}
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="10.1037/abc0000123"
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className="text-muted mt-1 text-xs">
          Shown on the preprint page and in the API. Leave it empty to remove it.
        </p>
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {save.error ? (
        <p role="alert" className="text-accent-700 w-full text-sm">
          {save.error instanceof Error ? save.error.message : String(save.error)}
        </p>
      ) : null}
    </form>
  )
}

/**
 * "We found N preprints from your OSF account": the last claim that found any, until this
 * browser dismisses it.
 */
function OsfClaimBanner({ claim }: { claim: OsfClaimNotice }) {
  const key = `psyarxiv:osf-claim-seen:${claim.id}`
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  if (hidden) return null
  return (
    <div className="card mb-6 flex items-start gap-3 p-4" role="status">
      <p className="text-ink m-0 flex-1 text-sm">
        We found {claim.preprints} {claim.preprints === 1 ? 'preprint' : 'preprints'} from your OSF
        account. {claim.preprints === 1 ? 'It is' : 'They are'} listed under Posted preprints, where
        you can add new versions or request a withdrawal.
      </p>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          try {
            localStorage.setItem(key, '1')
          } catch {
            // Private mode: it shows again next time, which is harmless.
          }
          setHidden(true)
        }}
      >
        Dismiss
      </button>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-xl">{title}</h2>
      {hint ? <p className="text-muted text-sm">{hint}</p> : null}
      <ul className="divide-line divide-y">{children}</ul>
    </section>
  )
}

export default function MyPreprints() {
  const { data: ctx } = useAppContext()
  const mine = useMine()

  if (ctx && !ctx.user) {
    return (
      <SignInRequired title="My preprints" returnTo="/my">
        <p>
          Sign in to see your submissions, the decisions on them, and the preprints you have posted.
        </p>
      </SignInRequired>
    )
  }

  const subs = mine.data?.submissions ?? []
  const preprints = mine.data?.preprints ?? []
  const claim = mine.data?.osfClaim

  return (
    <Page>
      <PageHeader
        title="My preprints"
        subtitle="Your submissions and their status, and the preprints you have posted."
        actions={
          <Link to="/submit/new" className="btn btn-accent">
            <FilePlus2 className="h-4 w-4" aria-hidden="true" /> New submission
          </Link>
        }
      />
      {claim ? <OsfClaimBanner claim={claim} /> : null}
      {mine.isLoading ? (
        <Loading label="Loading your preprints" rows={3} />
      ) : mine.error ? (
        <ErrorNote error={mine.error} />
      ) : !subs.length && !preprints.length ? (
        <Empty title="No submissions">
          Submissions you make will be listed here, with the decisions on them.{' '}
          <Link to="/submit" className="link">
            Start a submission
          </Link>
        </Empty>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((g) => {
            const list = subs.filter((s) => g.states.includes(s.state))
            return list.length ? (
              <Section key={g.title} title={g.title} hint={g.hint}>
                {list.map((s) => (
                  <SubmissionItem key={s.id} s={s} />
                ))}
              </Section>
            ) : null
          })}
          {preprints.length ? (
            <Section
              title="Posted preprints"
              hint="Add a new version or request a withdrawal here. Both are moderated like submissions."
            >
              {preprints.map((p) => (
                <PreprintItem key={p.id} p={p} />
              ))}
            </Section>
          ) : null}
          {ctx?.connectOsfUrl ? (
            <p className="text-muted text-xs">
              Posted preprints on OSF?{' '}
              <a href={ctx.connectOsfUrl} className="link">
                Connect your OSF account
              </a>{' '}
              and the ones you submitted there are listed here.
            </p>
          ) : null}
        </div>
      )}
    </Page>
  )
}
