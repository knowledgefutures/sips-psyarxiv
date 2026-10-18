/**
 * The current layout look (`data-look` on <html>, set by the style tool or a `?look=` preview
 * link — see src/lib/tokens.ts). Components that arrange themselves differently per look read
 * it here and re-render when it changes.
 */
import { useSyncExternalStore } from 'react'

import { LOOKS, PRESETS, applyTokens, type LookId } from './tokens'

function current(): LookId {
  const v = document.documentElement.dataset['look']
  return (LOOKS.some((l) => l.id === v) ? v : 'classic') as LookId
}

function subscribe(onChange: () => void): () => void {
  const obs = new MutationObserver(onChange)
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] })
  return () => obs.disconnect()
}

export function useLook(): LookId {
  return useSyncExternalStore(subscribe, current, () => 'classic' as LookId)
}

/**
 * `?look=editorial`: preview a whole look on this page load without saving anything — for
 * sending the client a link, and for testing. Returns the preset it applied, if any.
 */
export function applyLookFromUrl(): string | null {
  const id = new URLSearchParams(window.location.search).get('look')
  const preset = id ? PRESETS.find((p) => p.id === id) : null
  if (!preset) return null
  applyTokens(preset.values)
  return preset.id
}
