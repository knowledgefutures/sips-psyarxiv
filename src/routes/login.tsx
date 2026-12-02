/**
 * Sign-in. In production this page only bounces to KF; locally with DEV_LOGIN=1 it also offers
 * a no-OIDC sign-in by email, so every role can be tried without KF credentials.
 */
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { LegalLinks } from '~/components/public/LegalLinks'
import { Page, PageHeader } from '~/components/ui'
import { loginUrl, useAppContext } from '~/lib/context'

export default function Login() {
  const { data } = useAppContext()
  const [params] = useSearchParams()
  const returnTo = params.get('returnTo') ?? '/'
  const [email, setEmail] = useState('')
  return (
    <Page width="narrow">
      <PageHeader
        title="Sign in"
        subtitle="PsyArXiv uses Knowledge Futures accounts. An account is required to submit but not to read."
      />
      <a href={loginUrl(returnTo)} className="btn btn-primary">
        Continue with Knowledge Futures
      </a>
      <p className="text-ink-soft mt-4 max-w-md text-sm">
        Posted preprints on OSF? Choose <strong>Continue with OSF</strong> on the next screen and
        the preprints you submitted there come with you.
      </p>
      <LegalLinks className="mt-2 max-w-md" />
      {data?.devLogin ? (
        <form
          className="card mt-8 max-w-md space-y-3 p-5"
          onSubmit={(e) => {
            e.preventDefault()
            window.location.href = `/auth/dev-login?email=${encodeURIComponent(email)}&returnTo=${encodeURIComponent(returnTo)}`
          }}
        >
          <div className="text-sm font-semibold">Local sign-in (DEV_LOGIN)</div>
          <input
            className="input"
            type="email"
            required
            placeholder="someone@example.org"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn btn-secondary w-full">Sign in as this address</button>
        </form>
      ) : null}
    </Page>
  )
}
