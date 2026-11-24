/**
 * Cloudflare Turnstile above the Submit button (beta feedback #152), shown only when the site has
 * a Turnstile site key (`/api/context`). Usually it passes without asking anything; the token it
 * gives goes with the submit, and the Worker checks it with Cloudflare.
 */
import { useEffect, useRef } from 'react'

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface TurnstileApi {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string
      callback: (token: string) => void
      'expired-callback': () => void
      'error-callback': () => void
    },
  ) => string
  remove: (id: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<void> | null = null
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Turnstile did not load'))
    document.head.appendChild(s)
  })
  return loading
}

export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string
  onToken: (token: string | null) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let id: string | null = null
    let gone = false
    void loadScript().then(() => {
      if (gone || !el.current || !window.turnstile) return
      id = window.turnstile.render(el.current, {
        sitekey: siteKey,
        callback: (t) => onToken(t),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
      })
    })
    return () => {
      gone = true
      if (id && window.turnstile) window.turnstile.remove(id)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey])
  return <div ref={el} className="min-h-[65px]" />
}
