/**
 * Beta testing updates: what changed in answer to testers' notes, by day in the reader's time
 * zone, saying where on the site each change is (with a link) and crediting whoever flagged it.
 * Testers and admins only. The notes themselves are never shown here.
 */
import { ArrowRight } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router'

import { Badge } from '~/components/moderation/frame'
import { PageLoading, SignInRequired, StatusPage } from '~/components/public/states'
import { Empty, Page, PageHeader } from '~/components/ui'
import { formatDay, localDay, markBetaUpdatesSeen, useBetaUpdates } from '~/lib/beta'
import { useAppContext } from '~/lib/context'
import type { BetaUpdate } from '~/shared/beta'

export default function BetaUpdates() {
  const { data: ctx, isLoading: ctxLoading } = useAppContext()
  const { data, isLoading, error } = useBetaUpdates()

  useEffect(() => {
    if (data) markBetaUpdatesSeen(data.updates)
  }, [data])

  if (ctxLoading) return <PageLoading label="Loading" variant="block" />
  if (!ctx?.user) return <SignInRequired title="Beta testing updates" returnTo="/beta/updates" />
  if (!ctx.capabilities.isBetaTester && !ctx.capabilities.isAdmin)
    return (
      <StatusPage title="Beta testing updates">
        <p>This page is for the people testing the new PsyArXiv.</p>
      </StatusPage>
    )
  if (isLoading) return <PageLoading label="Loading updates" variant="block" />
  if (error || !data) return <StatusPage title="Updates could not be loaded" error={error} />

  // The server sends them newest first; grouping keeps that order.
  const days = new Map<string, BetaUpdate[]>()
  for (const u of data.updates) {
    const day = localDay(u.date)
    days.set(day, [...(days.get(day) ?? []), u])
  }

  return (
    <Page width="reading">
      <PageHeader
        eyebrow="Beta"
        title="Beta testing updates"
        subtitle="What has changed in answer to your feedback, newest first. Thank you to everyone testing."
      />
      {!days.size ? (
        <Empty title="No updates yet">
          Changes made in answer to feedback will be listed here.
        </Empty>
      ) : (
        <div className="space-y-10">
          {[...days].map(([day, updates]) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="border-line border-b pb-2 text-xl">
                {formatDay(day)}
              </h2>
              <ul className="divide-line divide-y">
                {updates.map((u) => (
                  <li key={u.id} className="py-4">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Badge tone={u.kind === 'fix' ? 'success' : 'info'}>
                        {u.kind === 'fix' ? 'Changed' : 'Answered'}
                      </Badge>
                      {u.place ? <span className="text-muted text-xs">{u.place}</span> : null}
                    </div>
                    <h3 className="text-ink mt-1.5 font-sans text-base font-semibold">{u.title}</h3>
                    {/* An answer's title is the question; its body is the answer. */}
                    {u.body ? (
                      <p
                        className={`mt-1 text-sm whitespace-pre-line ${u.kind === 'answer' ? 'text-ink' : 'text-ink-soft'}`}
                      >
                        {u.kind === 'answer' ? (
                          <span className="font-semibold">Answer: </span>
                        ) : null}
                        {u.body}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      {u.path ? (
                        <Link to={u.path} className="link inline-flex items-center gap-1">
                          Go to this page <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                      {u.credits.length ? (
                        <span className="text-muted">
                          Flagged by {list(u.credits)}
                          {u.mine ? (
                            <span className="text-brand-700 font-medium"> · from your note</span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Page>
  )
}

/** "A", "A and B", "A, B, and C". */
function list(names: string[]): string {
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`
}
