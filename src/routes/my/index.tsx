/**
 * My preprints: submissions grouped by what they need from you, and published preprints with
 * their author actions (update, request withdrawal, keywords, the journal article's DOI). Every
 * row shows the user's access to it in the same place.
 */
import { FilePlus2, GitBranchPlus, PencilLine, Undo2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { PreprintKeywords } from '~/components/PreprintKeywords'
import { SignInRequired } from '~/components/public/states'
import { PublicationDoi } from '~/components/PublicationDoi'
import { errorMessage, useMine, useSubmissionWrite } from '~/components/submit/api'
import { AppealBox, SubmitAgain } from '~/components/submit/Appeal'
import { PreprintPeople } from '~/components/submit/PreprintPeople'
import {
  Empty,
  ErrorNote,
  formatDate,
  Loading,
  Page,
  PageHeader,
  StateBadge,
} from '~/components/ui'
import { doiUrl } from '~/lib/catalog'
import { connectUrl, useAppContext } from '~/lib/context'
import type { MyPreprintRow, MySubmissionRow, OsfClaimNotice } from '~/shared/submission'
import { canTake } from '~/shared/workflow'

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
  {
    title: 'Drafts',
    hint: 'Only you and co-authors who can edit see these.',
    states: ['draft'],
  },
  { title: 'Decided', hint: '', states: ['accepted', 'rejected', 'declined', 'canceled'] },
]

const ACCESS: Record<string, string> = {
  submitter: 'Submitter, full access',
  admin: 'Admin, full access',
  write: 'Co-author, can edit',
  edit: 'Co-author, can edit',
  read: 'Co-author, can view',
  view: 'Co-author, can view',
}

/** The user's access to a submission or preprint, last in the row's badges on every row. */
function AccessBadge({ access }: { access: string | undefined | null }) {
  const label = access ? ACCESS[access] : undefined
  if (!label) return null
  return (
    <span className="badge border-line bg-surface text-ink-soft">
      <span className="sr-only">Your access: </span>
      {label}
    </span>
  )
}

/** A submission from OSF's history: shown for the record, with nothing to open or edit. */
function OsfSubmissionItem({ s }: { s: MySubmissionRow }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ink font-serif text-lg">{s.title || 'Untitled submission'}</span>
        <StateBadge state={s.state} />
        <span className="badge border-line text-muted">From OSF</span>
        <AccessBadge access="submitter" />
      </div>
      <div className="text-muted mt-1 text-xs">
        {s.submittedAt ? `Submitted ${formatDate(s.submittedAt)}` : ''}
        {s.decidedAt ? ` · Decided ${formatDate(s.decidedAt)}` : ''}
      </div>
      {/* The moderator's message, which OSF showed the author too (PsyArXiv's comments were
          not private there, and anonymous: so no name, as for decisions made here). Whole: these
          rows have no History page to read the rest on. */}
      {s.lastMessage?.message ? (
        <p className="text-ink-soft mt-2 max-w-3xl text-sm whitespace-pre-line">
          “{s.lastMessage.message}”
        </p>
      ) : null}
      {s.state === 'rejected' ? (
        <>
          <div className="mt-2 flex flex-wrap gap-2">
            <SubmitAgain id={s.id} small />
          </div>
          <AppealBox id={s.id} className="mt-2" />
        </>
      ) : null}
    </li>
  )
}

/**
 * "Cancel submission", confirmed inline: a submission taken out of moderation before a decision
 * is canceled, never a withdrawal.
 */
function CancelButton({ id }: { id: string }) {
  const [confirm, setConfirm] = useState(false)
  const write = useSubmissionWrite(id)
  if (!confirm)
    return (
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirm(true)}>
        Cancel submission
      </button>
    )
  return (
    <div className="border-line w-full rounded border p-3 text-sm">
      <p className="text-ink font-medium">Cancel this submission?</p>
      <p className="text-ink-soft mt-1">
        It leaves moderation and cannot be reopened. It was never public, so it is not a withdrawal.
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={write.transition.isPending}
          onClick={() => write.transition.mutate('cancel', { onSuccess: () => setConfirm(false) })}
        >
          Cancel submission
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
          Keep it
        </button>
      </div>
      {write.transition.error ? (
        <p role="alert" className="text-accent-700 mt-2">
          {errorMessage(write.transition.error)}
        </p>
      ) : null}
    </div>
  )
}

function SubmissionItem({ s }: { s: MySubmissionRow }) {
  if (s.source === 'osf') return <OsfSubmissionItem s={s} />
  const viewOnly = s.role === 'view'
  const editable = !viewOnly && (s.state === 'draft' || s.state === 'revisions_requested')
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
        <AccessBadge access={s.role} />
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
        <Link to={`/my/${s.id}`} className="btn btn-secondary btn-sm">
          History
        </Link>
        {s.state === 'accepted' && s.preprintId ? (
          <Link to={`/preprint/${s.preprintId}`} className="btn btn-secondary btn-sm">
            View preprint
          </Link>
        ) : null}
        {canTake('cancel', s.state) ? <CancelButton id={s.id} /> : null}
      </div>
    </li>
  )
}

function PreprintItem({ p }: { p: MyPreprintRow }) {
  const pendingWithdrawal = p.withdrawal?.state === 'pending'
  // Read permission on OSF, or a co-author who can view, lists it here with no actions.
  const readOnly = p.role === 'read'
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
        <AccessBadge access={p.role} />
      </div>
      <div className="text-muted mt-1 text-xs">
        First posted {formatDate(p.firstPostedAt)}
        {p.currentVersion > 1
          ? ` · Version ${p.currentVersion} posted ${formatDate(p.versionPostedAt)}`
          : ''}
        {p.doi ? (
          <>
            {' · DOI '}
            <a href={doiUrl(p.doi)} target="_blank" rel="noreferrer" className="link break-all">
              {doiUrl(p.doi)}
            </a>
          </>
        ) : null}
      </div>
      {p.state === 'published' && !readOnly ? (
        <>
          <PreprintKeywords preprintId={p.id} keywords={p.tags} invalidate={['my-submissions']} />
          <PublicationDoi
            preprintId={p.id}
            publicationDoi={p.publicationDoi}
            invalidate={['my-submissions']}
          />
        </>
      ) : null}
      {pendingWithdrawal ? (
        <p className="text-ink-soft mt-2 text-sm">
          Withdrawal requested {formatDate(p.withdrawal!.createdAt)}, awaiting a moderator.
          {p.withdrawal!.mine !== false ? (
            <>
              {' '}
              <Link to={`/my/withdraw/${p.id}?request=${p.withdrawal!.id}`} className="link">
                View request
              </Link>
            </>
          ) : (
            ' A co-author asked.'
          )}
        </p>
      ) : null}
      {p.state === 'published' && !readOnly ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {p.openSubmissionId && p.openSubmissionMine === false ? (
            <span className="text-ink-soft text-sm">Another author has an update in progress.</span>
          ) : p.openSubmissionId ? (
            <Link to={`/submit/${p.openSubmissionId}`} className="btn btn-secondary btn-sm">
              <GitBranchPlus className="h-3.5 w-3.5" aria-hidden="true" /> Update in progress
            </Link>
          ) : (
            <Link
              to={`/submit/new?version=${p.id}`}
              className="btn btn-secondary btn-sm"
              title="Change the manuscript, title, authors, license, links, or other details. A moderator reviews the update, and it becomes a new version."
            >
              <PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Update preprint
            </Link>
          )}
          {!pendingWithdrawal ? (
            <Link to={`/my/withdraw/${p.id}`} className="btn btn-secondary btn-sm">
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Request withdrawal
            </Link>
          ) : null}
        </div>
      ) : null}
      {p.managesAccess ? <PreprintPeople preprintId={p.id} /> : null}
    </li>
  )
}

/**
 * "We linked your OSF account": after the last claim that found any preprints, until this browser
 * dismisses it. No count: the one counted at the claim went stale as later imports (OSF
 * permissions) added more, and Posted preprints shows them all.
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
        We linked your OSF account. Your preprints from OSF are listed under Posted preprints. Where
        you could edit one on OSF, you can add new versions or request a withdrawal here.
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
              hint="Update a preprint or request a withdrawal here. Both are moderated like submissions; keywords and the journal article DOI change without moderation."
            >
              {preprints.map((p) => (
                <PreprintItem key={p.id} p={p} />
              ))}
            </Section>
          ) : null}
          {ctx?.user && !ctx.user.osfGuid ? (
            <p className="text-muted text-xs">
              Posted preprints on OSF?{' '}
              <a href={connectUrl('osf', '/my')} className="link">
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
