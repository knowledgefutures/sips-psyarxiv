/**
 * Profile: name and email come from the KF account, and so does the person's ORCID: it is
 * connected by signing in to ORCID through KF (`connectUrl('orcid')`), never typed, because
 * submitting needs one that is proven theirs (crum S16, beta feedback #158). OSF is connected
 * the same way. Affiliation and (for moderators) languages are PsyArXiv's.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { PageLoading, SignInRequired } from '~/components/public/states'
import { formatDate, Page, PageHeader } from '~/components/ui'
import { Avatar } from '~/components/UserMenu'
import { api } from '~/lib/api-client'
import { connectUrl, safeReturnPath, useAppContext, type AppContext } from '~/lib/context'
import { atLeast, ROLE_LABELS } from '~/shared/roles'
import { LANGUAGES } from '~/shared/submission'

export default function Account() {
  const { data: ctx, isLoading } = useAppContext()
  if (isLoading) return <PageLoading label="Loading your profile" variant="block" />
  if (!ctx?.user) {
    return (
      <SignInRequired title="Profile" returnTo="/account">
        <p>Sign in to connect your ORCID iD and add your affiliation.</p>
      </SignInRequired>
    )
  }
  return <AccountForm key={ctx.user.id} ctx={ctx} user={ctx.user} />
}

function AccountForm({ ctx, user }: { ctx: AppContext; user: NonNullable<AppContext['user']> }) {
  const qc = useQueryClient()
  const [affiliation, setAffiliation] = useState(user.affiliation ?? '')
  const [languages, setLanguages] = useState<string[]>(user.languages ?? [])
  const [saved, setSaved] = useState(false)
  // Where the person was sent from, such as a submission that needs their ORCID.
  const [params] = useSearchParams()
  const returnTo = safeReturnPath(params.get('return'))
  const navigate = useNavigate()

  const save = useMutation({
    mutationFn: () =>
      api('/api/me', {
        method: 'PUT',
        body: { affiliation: affiliation.trim() || null, languages },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['context'] })
      if (returnTo) {
        void navigate(returnTo)
        return
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    },
  })

  return (
    <Page width="narrow">
      <PageHeader
        title="Profile"
        subtitle="How you appear to moderators and on the preprints you submit."
      />
      {returnTo ? (
        <p className="text-ink-soft -mt-2 mb-6 text-sm">
          Saving takes you back to{' '}
          <Link to={returnTo} className="link">
            {returnTo.startsWith('/submit/') ? 'your submission' : 'the page you came from'}
          </Link>
          .
        </p>
      ) : null}

      <section className="card mb-6 flex flex-wrap items-center gap-4 p-5">
        <Avatar name={user.name} image={user.image} size={52} />
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-ink font-semibold">{user.name}</div>
          <div className="text-ink-soft text-sm">{user.email}</div>
          <div className="text-muted text-xs">
            {ROLE_LABELS[user.role]} · on PsyArXiv since {formatDate(user.createdAt)}
          </div>
        </div>
        {ctx.accountUrl ? (
          <a
            href={ctx.accountUrl}
            className="btn btn-ghost btn-sm sm:ml-auto"
            target="_blank"
            rel="noreferrer"
          >
            Change name or email <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </section>

      <section className="card mb-6 p-5" aria-labelledby="orcid-heading">
        <h2 id="orcid-heading" className="text-lg">
          ORCID iD
        </h2>
        {user.orcid && user.orcidVerified ? (
          <p className="text-ink-soft mt-1 flex flex-wrap items-center gap-1 text-sm">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Connected:{' '}
            <a
              href={`https://orcid.org/${user.orcid}`}
              target="_blank"
              rel="noreferrer"
              className="link font-mono"
            >
              {user.orcid}
            </a>
          </p>
        ) : (
          <>
            <p className="text-ink-soft mt-1 text-sm">
              {user.orcid ? (
                <>
                  Your profile lists <span className="font-mono">{user.orcid}</span>, typed in
                  before ORCID had to be connected. Connect ORCID to confirm it is yours.
                </>
              ) : (
                'Not connected yet.'
              )}{' '}
              Submitting needs an iD you have signed in to ORCID with, which shows it is yours.
            </p>
            <a
              href={connectUrl('orcid', returnTo ?? '/account')}
              className="btn btn-secondary btn-sm mt-3"
            >
              Connect ORCID
            </a>
          </>
        )}
        <p className="hint mt-3">
          Moderators consult your ORCID record to confirm authorship, so please keep the works
          listed on it up to date. If you do not have an iD,{' '}
          <a href="https://orcid.org/register" target="_blank" rel="noreferrer" className="link">
            register at orcid.org
          </a>{' '}
          (free).
        </p>
      </section>

      <section className="card mb-6 p-5" aria-labelledby="osf-heading">
        <h2 id="osf-heading" className="text-lg">
          OSF account
        </h2>
        {user.osfGuid ? (
          <p className="text-ink-soft mt-1 text-sm">
            Connected:{' '}
            <a
              href={`https://osf.io/${user.osfGuid}/`}
              target="_blank"
              rel="noreferrer"
              className="link font-mono"
            >
              osf.io/{user.osfGuid}
            </a>
            . The preprints you submitted on OSF are listed under{' '}
            <Link to="/my" className="link">
              My preprints
            </Link>
            .
          </p>
        ) : (
          <>
            <p className="text-ink-soft mt-1 text-sm">
              Connect the OSF account you used before the move, and the preprints you submitted
              there come to this account. Moderators see your PsyArXiv history on OSF when you
              submit.
              {atLeast(user.role, 'moderator')
                ? ' If you moderated PsyArXiv on OSF, your decisions there count toward your moderation history here.'
                : ''}
            </p>
            <a href={connectUrl('osf', '/my')} className="btn btn-secondary btn-sm mt-3">
              Connect OSF account
            </a>
          </>
        )}
      </section>

      <form
        className="card space-y-6 p-5"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div>
          <label htmlFor="affiliation" className="label">
            Affiliation
          </label>
          <input
            id="affiliation"
            className="input max-w-lg"
            value={affiliation}
            placeholder="University or organization"
            onChange={(e) => setAffiliation(e.target.value)}
          />
          <p className="hint">Prefilled as your affiliation on new submissions.</p>
        </div>

        {/* Only moderators read submissions; authors were confused by it (beta feedback). */}
        {atLeast(user.role, 'moderator') ? (
          <fieldset>
            <legend className="label">Languages you read</legend>
            <p className="hint mb-2">
              When a submission is flagged for its language, the flag names the moderators who read
              it, so others can hand it to you.
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              {LANGUAGES.map((l) => (
                <label key={l.code} className="text-ink-soft flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-[var(--brand)]"
                    checked={languages.includes(l.code)}
                    onChange={(e) =>
                      setLanguages((prev) =>
                        e.target.checked ? [...prev, l.code] : prev.filter((x) => x !== l.code),
                      )
                    }
                  />
                  {l.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : returnTo ? 'Save and go back' : 'Save profile'}
          </button>
          <span role="status" aria-live="polite" className="text-sm text-emerald-800">
            {saved ? 'Saved' : ''}
          </span>
          {save.error ? (
            <span role="alert" className="text-accent-700 text-sm">
              {save.error instanceof Error ? save.error.message : String(save.error)}
            </span>
          ) : null}
        </div>
      </form>

      <p className="text-muted mt-6 text-sm">
        <Link to="/my" className="link">
          My preprints
        </Link>{' '}
        ·{' '}
        <Link to="/submit" className="link">
          Submit a preprint
        </Link>
      </p>
    </Page>
  )
}
