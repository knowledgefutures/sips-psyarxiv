/**
 * Whole-page states shared by the public and author pages: loading, not found, sign in to
 * continue, and the back link above a detail page. One container and one left edge for all of
 * them (src/components/ui.tsx `Page`), so moving between pages never shifts the title.
 */
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { ErrorNote, Loading, Page, PageHeader } from '~/components/ui'
import { loginUrl } from '~/lib/context'

import { LegalLinks } from './LegalLinks'

/** A page whose data hasn't arrived: the skeleton inside the standard container. */
export function PageLoading({
  label = 'Loading',
  rows = 5,
  variant = 'list',
}: {
  label?: string
  rows?: number
  variant?: 'list' | 'block'
}) {
  return (
    <Page>
      <Loading label={label} rows={rows} variant={variant} />
    </Page>
  )
}

/** A page that ends in a message and a way on: not found, can't continue, an error. */
export function StatusPage({
  title,
  children,
  actions,
  error,
}: {
  title: ReactNode
  children?: ReactNode
  actions?: ReactNode
  error?: unknown
}) {
  return (
    <Page width="narrow">
      <PageHeader title={title} />
      {error ? <ErrorNote error={error} /> : null}
      {children ? <div className="text-ink-soft space-y-3">{children}</div> : null}
      {actions ? <div className="mt-6 flex flex-wrap gap-2">{actions}</div> : null}
    </Page>
  )
}

/** "Sign in to continue", coming back to `returnTo`. */
export function SignInRequired({
  title,
  returnTo,
  children,
}: {
  title: ReactNode
  returnTo: string
  children?: ReactNode
}) {
  return (
    <StatusPage
      title={title}
      actions={
        <a href={loginUrl(returnTo)} className="btn btn-primary">
          Sign in to continue
        </a>
      }
    >
      {children ?? (
        <p>
          PsyArXiv uses Knowledge Futures accounts. If you do not have an account, you can create
          one on the next screen.
        </p>
      )}
      <LegalLinks className="mt-3" />
    </StatusPage>
  )
}

/** The link back to a list, above a detail page's title. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="btn-link mb-4">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {children}
    </Link>
  )
}
