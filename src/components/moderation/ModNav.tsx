/** The moderation area's sub-navigation, with live counts. */
import { useQuery } from '@tanstack/react-query'
import { NavLink } from 'react-router'

import { apiGet } from '~/lib/api-client'

export function useModSummary() {
  return useQuery({
    queryKey: ['mod-summary'],
    queryFn: () => apiGet<{ pending: number; withdrawals: number }>('/api/moderation/summary'),
    refetchInterval: 60_000,
  })
}

const tab = ({ isActive }: { isActive: boolean }) =>
  `inline-flex items-center gap-2 border-b-2 px-1 pb-2 text-sm font-medium ${
    isActive
      ? 'border-brand-600 text-ink'
      : 'border-transparent text-ink-soft hover:border-line hover:text-ink'
  }`

function Count({ n }: { n: number | undefined }) {
  if (n == null) return null
  return (
    <span className="bg-brand-50 text-brand-700 rounded-full px-2 py-0.5 text-xs tabular-nums">
      {n}
    </span>
  )
}

export function ModNav() {
  const { data } = useModSummary()
  return (
    <nav aria-label="Moderation" className="border-line mb-6 flex gap-6 border-b">
      <NavLink to="/moderation" end className={tab}>
        Submissions <Count n={data?.pending} />
      </NavLink>
      <NavLink to="/moderation/withdrawals" className={tab}>
        Withdrawal requests <Count n={data?.withdrawals} />
      </NavLink>
      <NavLink to="/moderation/history" className={tab}>
        OSF history
      </NavLink>
      <NavLink to="/about/workflow" className={tab}>
        How decisions work
      </NavLink>
    </nav>
  )
}
