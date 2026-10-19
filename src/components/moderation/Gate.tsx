/**
 * Role gate for the moderation and admin areas. The API enforces the same floor; this only
 * decides what to render while signed out or without the role.
 */
import type { ReactNode } from 'react'

import { Loading, Page, PageHeader } from '~/components/ui'
import { loginUrl, useAppContext } from '~/lib/context'

export function RoleGate({ need, children }: { need: 'moderator' | 'admin'; children: ReactNode }) {
  const { data, isLoading } = useAppContext()
  const area = need === 'admin' ? 'Admin' : 'Moderation'
  const who = need === 'admin' ? 'admins' : 'moderators'
  if (isLoading || !data) {
    return (
      <Page>
        <Loading label="Checking your access" />
      </Page>
    )
  }
  if (!data.user) {
    return (
      <Page width="narrow">
        <PageHeader
          eyebrow={area}
          title="Sign in to continue"
          subtitle={`This area is for PsyArXiv ${who}.`}
        />
        <a className="btn btn-primary" href={loginUrl()}>
          Sign in
        </a>
      </Page>
    )
  }
  const ok = need === 'admin' ? data.capabilities.isAdmin : data.capabilities.isModerator
  if (!ok) {
    return (
      <Page width="narrow">
        <PageHeader
          eyebrow={area}
          title="Access restricted"
          subtitle={`This area is for PsyArXiv ${who}. An administrator can assign the role under Admin → People.`}
        />
      </Page>
    )
  }
  return <>{children}</>
}
