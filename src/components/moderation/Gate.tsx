/**
 * Role gate for the moderation and admin areas. The API enforces the same floor; this only
 * decides what to render while signed out or without the role.
 */
import type { ReactNode } from 'react'

import { Loading } from '~/components/ui'
import { loginUrl, useAppContext } from '~/lib/context'

export function RoleGate({ need, children }: { need: 'moderator' | 'admin'; children: ReactNode }) {
  const { data, isLoading } = useAppContext()
  if (isLoading || !data) return <Loading />
  if (!data.user) {
    return (
      <div className="page max-w-lg py-20 text-center">
        <h1 className="text-2xl">Sign in to continue</h1>
        <p className="text-ink-soft mt-2">
          This area is for PsyArXiv {need === 'admin' ? 'admins' : 'moderators'}.
        </p>
        <a className="btn btn-primary mt-6" href={loginUrl()}>
          Sign in
        </a>
      </div>
    )
  }
  const ok = need === 'admin' ? data.capabilities.isAdmin : data.capabilities.isModerator
  if (!ok) {
    return (
      <div className="page max-w-lg py-20 text-center">
        <h1 className="text-2xl">You don't have access to this</h1>
        <p className="text-ink-soft mt-2">
          This area is for PsyArXiv {need === 'admin' ? 'admins' : 'moderators'}. An admin can give
          your account the role under Admin → People.
        </p>
      </div>
    )
  }
  return <>{children}</>
}
