/** How each triage flag looks, everywhere it appears. */
import type { Flag } from './types'

export const FLAG_STYLE: Record<Flag['kind'], { label: string; tone: string }> = {
  tricky: { label: 'Tricky', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  language: { label: 'Language', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  second_opinion: {
    label: 'Second opinion',
    tone: 'border-violet-300 bg-violet-50 text-violet-900',
  },
  spam: { label: 'Possible spam', tone: 'border-accent-400 bg-accent-50 text-accent-700' },
  appeal: { label: 'Appeal', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  training: { label: 'Training case', tone: 'border-teal-300 bg-teal-50 text-teal-900' },
}
