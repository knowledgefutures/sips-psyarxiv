/**
 * Sign-in. In production this page only bounces to KF; locally with DEV_LOGIN=1 it also offers
 * a no-OIDC sign-in by email, so every role can be tried without KF credentials.
 */
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { loginUrl, useAppContext } from '~/lib/context'

export default function Login() {
  const { data } = useAppContext()
  const [params] = useSearchParams()
  const returnTo = params.get('returnTo') ?? '/'
  const [email, setEmail] = useState('')
  return (
    <div className="page max-w-md py-16">
      <h1 className="text-3xl">Sign in</h1>
      <p className="text-ink-soft mt-2">
        PsyArXiv uses Knowledge Futures accounts. Reading needs no account; you need one to submit.
      </p>
      <a href={loginUrl(returnTo)} className="btn btn-primary mt-6 w-full">
        Continue with Knowledge Futures
      </a>
      {data?.devLogin ? (
        <form
          className="card mt-8 space-y-3 p-4"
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
    </div>
  )
}
