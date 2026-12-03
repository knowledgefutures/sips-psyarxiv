/**
 * "View on page" for beta feedback: an admin opening a page with `?px-feedback=<id>` sees the
 * element the tester pointed to outlined, with the note beside it. The element is found by its
 * CSS path when that still matches its text; otherwise by its text, since paths shift as the
 * site changes; and when neither finds it, the card says so and offers the snapshot taken at
 * the time.
 *
 * On staging, whose notes go to production's list, production's link carries the note itself in
 * `?px-note=` (lib/relayed-note.ts), since this site's database doesn't have it.
 */
import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { apiGet } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'
import { decodeRelayedNote, RELAYED_NOTE_PARAM } from '~/lib/relayed-note'

interface Note {
  id: string
  number?: number | null
  path: string
  selector: string | null
  elementText: string | null
  note: string
  hasScreenshot: boolean
  userName: string | null
}

type Found = { el: Element; how: 'path' | 'text' } | null

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

function locate(selector: string | null, text: string | null): Found {
  const want = norm(text)
  if (selector) {
    try {
      const el = document.querySelector(selector)
      if (el && (!want || norm(el.textContent).startsWith(want.slice(0, 40)))) {
        return { el, how: 'path' }
      }
    } catch {
      /* a path that is no longer valid CSS: fall through to the text */
    }
  }
  if (!want) return null
  // The smallest element whose text starts the same way: the stored text is cut at 200
  // characters, so a longer element still matches on its opening.
  const key = want.slice(0, 80)
  let best: Element | null = null
  let bestLen = Infinity
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[data-feedback-ui]')) continue
    const t = norm(el.textContent)
    if (t.length >= key.length && t.length < bestLen && t.startsWith(key)) {
      best = el
      bestLen = t.length
    }
  }
  return best ? { el: best, how: 'text' } : null
}

export function FeedbackLocator() {
  const { data: ctx } = useAppContext()
  const [params, setParams] = useSearchParams()
  // A note's id only: it goes into an address this page fetches.
  const asked = params.get('px-feedback')
  const id = asked && /^[0-9a-f-]{36}$/i.test(asked) ? asked : null
  const [fetched, setFetched] = useState<Note | null>(null)
  const [found, setFound] = useState<Found | 'searching'>('searching')
  const [rect, setRect] = useState<DOMRect | null>(null)
  const admin = !!ctx?.capabilities.isAdmin
  const relayedParam = ctx?.staging ? params.get(RELAYED_NOTE_PARAM) : null
  const relayed = !!relayedParam
  const relayedNote = useMemo<Note | null>(() => {
    const n = relayedParam ? decodeRelayedNote(relayedParam) : null
    return n && { id: '', path: '', hasScreenshot: false, userName: null, ...n }
  }, [relayedParam])
  const note = relayed ? relayedNote : fetched

  useEffect(() => {
    if (relayed || !id || !admin) return
    let live = true
    apiGet<Note>(`/api/admin/feedback/${id}`).then(
      (n) => live && setFetched(n),
      () => live && setFetched(null),
    )
    return () => {
      live = false
    }
  }, [id, admin, relayed])

  // The page's data may still be loading: look for up to six seconds.
  useEffect(() => {
    // A note with no element is about the whole page; the card says so (see `pageOnly`).
    if (!note || (!note.selector && !note.elementText)) return
    let tries = 0
    const timer = setInterval(() => {
      const f = locate(note.selector, note.elementText)
      if (f || ++tries > 24) {
        clearInterval(timer)
        setFound(f)
        f?.el.scrollIntoView({ block: 'center' })
      }
    }, 250)
    return () => clearInterval(timer)
  }, [note])

  // Keep the outline on the element as the page scrolls or resizes.
  useEffect(() => {
    if (!found || found === 'searching') return
    let frame = 0
    const update = () => {
      setRect(found.el.getBoundingClientRect())
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [found])

  if (!note || (!relayed && (!id || !admin))) return null

  const close = () => {
    params.delete('px-feedback')
    params.delete(RELAYED_NOTE_PARAM)
    setParams(params, { replace: true })
  }

  return (
    <div data-feedback-ui="">
      {rect && found && found !== 'searching' ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[9998] rounded border-[3px] border-[var(--accent)] shadow-[0_0_0_9999px_rgb(0_0_0/0.12)]"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
          }}
        />
      ) : null}
      <div
        role="dialog"
        aria-label="Feedback on this page"
        className="card fixed bottom-4 left-4 z-[9999] w-[min(24rem,calc(100vw-2rem))] p-4 text-sm shadow-xl"
      >
        <div className="mb-1 flex items-start justify-between gap-2">
          <div className="text-muted text-xs">
            {relayed
              ? `Note${note.number ? ` #${note.number}` : ''} from the feedback list`
              : `Feedback from ${note.userName ?? 'someone'}`}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm -mt-1 -mr-2"
            aria-label="Close"
            onClick={close}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className="text-ink whitespace-pre-line">{note.note}</p>
        <p role="status" className="text-ink-soft mt-2 text-xs">
          {!note.selector && !note.elementText
            ? 'No element was selected; the note is about the page.'
            : found === 'searching'
              ? 'Looking for the element…'
              : found?.how === 'path'
                ? 'The element is outlined.'
                : found?.how === 'text'
                  ? 'The page has changed since; the element was found by its text and is outlined.'
                  : 'The element can no longer be found on this page; it may have changed or moved.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-3 text-xs">
          {note.hasScreenshot ? (
            <a
              className="link"
              href={`/api/admin/feedback/${note.id}/screenshot`}
              target="_blank"
              rel="noreferrer"
            >
              Snapshot from the time
            </a>
          ) : null}
          {relayed ? null : (
            <Link className="link" to="/staff/feedback">
              All feedback
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
