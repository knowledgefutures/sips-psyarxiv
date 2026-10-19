/** The moderation area's sub-navigation, with live counts. */
import { useQuery } from '@tanstack/react-query'

import { TabNav } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

export function useModSummary() {
  return useQuery({
    queryKey: ['mod-summary'],
    queryFn: () => apiGet<{ pending: number; withdrawals: number }>('/api/moderation/summary'),
    refetchInterval: 60_000,
  })
}

export function ModNav() {
  const { data } = useModSummary()
  return (
    <TabNav
      label="Moderation"
      items={[
        { to: '/moderation', label: 'Submissions', count: data?.pending, end: true },
        { to: '/moderation/withdrawals', label: 'Withdrawal requests', count: data?.withdrawals },
        { to: '/moderation/history', label: 'Decision history' },
        { to: '/about/workflow', label: 'How decisions work' },
      ]}
    />
  )
}
