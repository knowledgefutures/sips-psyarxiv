/**
 * "View on page" for a note staging relayed to production's list: the note lives in production's
 * database, so the link to staging carries what the outline needs in `?px-note=`, base64url JSON
 * of its number, element and the start of its text (FeedbackLocator reads it).
 */
export interface RelayedNote {
  number: number | null
  selector: string | null
  elementText: string | null
  note: string
}

export const RELAYED_NOTE_PARAM = 'px-note'

const toBase64Url = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const fromBase64Url = (s: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)),
  )

export function encodeRelayedNote(n: RelayedNote): string {
  return toBase64Url(
    JSON.stringify({
      n: n.number,
      s: n.selector,
      t: n.elementText?.slice(0, 300) ?? null,
      x: n.note.length > 300 ? `${n.note.slice(0, 300)}…` : n.note,
    }),
  )
}

export function decodeRelayedNote(param: string): RelayedNote | null {
  try {
    const o = JSON.parse(fromBase64Url(param)) as Record<string, unknown>
    const str = (v: unknown) => (typeof v === 'string' ? v : null)
    return {
      number: typeof o['n'] === 'number' ? o['n'] : null,
      selector: str(o['s']),
      elementText: str(o['t']),
      note: str(o['x']) ?? '',
    }
  } catch {
    return null
  }
}

/** The page a note was left on, with the element outlined: here, or on the site that relayed it. */
export function notePageUrl(f: {
  id: string
  path: string
  site?: string | null
  number: number | null
  selector: string | null
  elementText: string | null
  note: string
}): string {
  const join = f.path.includes('?') ? '&' : '?'
  return f.site
    ? `${f.site}${f.path}${join}${RELAYED_NOTE_PARAM}=${encodeRelayedNote(f)}`
    : `${f.path}${join}px-feedback=${f.id}`
}
