/** A triage flag as a badge, in the queue's cards and table. */
import { Flag as FlagIcon } from 'lucide-react'

import { FLAG_STYLE } from './flags'
import type { Flag } from './types'

export function FlagBadge({ flag }: { flag: Pick<Flag, 'kind' | 'value'> }) {
  return (
    <span className={`badge whitespace-nowrap ${FLAG_STYLE[flag.kind].tone}`}>
      <FlagIcon className="h-3 w-3" aria-hidden="true" /> {FLAG_STYLE[flag.kind].label}
      {flag.value ? ` · ${flag.value.toUpperCase()}` : ''}
    </span>
  )
}
