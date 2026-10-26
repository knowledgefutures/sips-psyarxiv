/**
 * Beta testing feedback: a small control in the bottom-right corner for beta testers. A note
 * records the page, optionally an element the tester points to, and a snapshot: of that element
 * with a little of its surroundings, outlined, taken when they pick it; or of the visible
 * window when they send without picking one. The snapshot stays true after the page changes,
 * when the element's CSS path may no longer find it. Admins review notes under Admin, Feedback.
 */
import { Crosshair, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { apiPost } from '~/lib/api-client'
import { useUnseenBetaUpdates } from '~/lib/beta'
import { useAppContext } from '~/lib/context'

import { Notice } from './ui'

interface Picked {
  selector: string
  text: string
  label: string
  /** JPEG data URL of the element and its surroundings, or null if the capture failed. */
  snapshot: string | null
}

/** A CSS path short enough to read and specific enough to find the element again. */
function selectorFor(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  while (node && node !== document.body && parts.length < 6) {
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`)
      break
    }
    const tag = node.tagName.toLowerCase()
    const parent: Element | null = node.parentElement
    const same = parent ? [...parent.children].filter((c) => c.tagName === node!.tagName) : []
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag)
    node = parent
  }
  return parts.join(' > ')
}

const PAD = 48
const MAX_W = 1600
const MAX_H = 1200

/**
 * A JPEG of part of the page, in viewport coordinates, with `outline` (also viewport
 * coordinates) drawn on it. html-to-image renders through the browser, so modern CSS comes out
 * right; embedded frames (the manuscript viewer) come out blank. Anything inside
 * [data-feedback-ui] is left out.
 */
async function capture(
  region: { x: number; y: number; w: number; h: number },
  outline: DOMRect | null,
): Promise<string | null> {
  try {
    const { toCanvas } = await import('html-to-image')
    // Render a band of the page at its real width (a narrower clone would re-wrap the text),
    // then crop the region out of it.
    const pageWidth = document.documentElement.clientWidth
    const opts = {
      pixelRatio: 1,
      width: pageWidth,
      height: region.h,
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      filter: (n: HTMLElement) => !(n instanceof Element && n.closest('[data-feedback-ui]')),
      style: {
        transform: `translate(${-window.scrollX}px, ${-(region.y + window.scrollY)}px)`,
        transformOrigin: 'top left',
      },
    }
    const timeout = <T,>(p: Promise<T>) =>
      Promise.race([
        p,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
      ])
    // Embedding the web fonts can fail on cross-origin stylesheets; fall back to system fonts.
    const band = await timeout(toCanvas(document.body, opts)).catch(() =>
      timeout(toCanvas(document.body, { ...opts, skipFonts: true })),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(region.w, pageWidth)
    canvas.height = region.h
    canvas
      .getContext('2d')!
      .drawImage(
        band,
        Math.max(0, region.x),
        0,
        canvas.width,
        region.h,
        0,
        0,
        canvas.width,
        region.h,
      )
    if (outline) {
      const ctx = canvas.getContext('2d')!
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent')
      ctx.lineWidth = 3
      ctx.strokeRect(
        outline.left - region.x - 3,
        outline.top - region.y - 3,
        outline.width + 6,
        outline.height + 6,
      )
    }
    return canvas.toDataURL('image/jpeg', 0.82)
  } catch {
    return null
  }
}

/** The element and a margin around it, kept on the page and to a sensible size. */
function regionAround(r: DOMRect) {
  const x = Math.max(-window.scrollX, r.left - PAD)
  const y = Math.max(-window.scrollY, r.top - PAD)
  return {
    x,
    y,
    w: Math.min(MAX_W, Math.ceil(r.width + PAD * 2)),
    h: Math.min(MAX_H, Math.ceil(r.height + PAD * 2)),
  }
}

async function describe(el: Element): Promise<Picked> {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const role = el.getAttribute('aria-label') ?? el.tagName.toLowerCase()
  const rect = el.getBoundingClientRect()
  return {
    selector: selectorFor(el),
    text,
    label: text ? `${role}: “${text.slice(0, 60)}”` : role,
    snapshot: await capture(regionAround(rect), rect),
  }
}

/** Pointing mode: outline whatever is under the cursor; a click picks it, Escape cancels. */
function usePicker(
  active: boolean,
  onPick: (p: Picked | null) => void,
  onBusy: () => void,
  panel: HTMLElement | null,
) {
  useEffect(() => {
    if (!active) return
    const box = document.createElement('div')
    box.setAttribute('aria-hidden', 'true')
    box.dataset['feedbackUi'] = ''
    box.style.cssText =
      'position:fixed;pointer-events:none;z-index:9998;border:2px solid var(--accent);background:color-mix(in srgb, var(--accent) 12%, transparent);border-radius:3px;transition:all 60ms'
    document.body.appendChild(box)
    document.body.style.cursor = 'crosshair'
    const inPanel = (t: EventTarget | null) => !!panel && t instanceof Node && panel.contains(t)
    const move = (e: MouseEvent) => {
      if (inPanel(e.target) || !(e.target instanceof Element)) {
        box.style.display = 'none'
        return
      }
      const r = e.target.getBoundingClientRect()
      Object.assign(box.style, {
        display: 'block',
        top: `${r.top}px`,
        left: `${r.left}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      })
    }
    const click = (e: MouseEvent) => {
      if (inPanel(e.target) || !(e.target instanceof Element)) return
      e.preventDefault()
      e.stopPropagation()
      box.style.display = 'none'
      onBusy()
      void describe(e.target).then(onPick)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onPick(null)
    }
    document.addEventListener('mousemove', move, true)
    document.addEventListener('click', click, true)
    document.addEventListener('keydown', key, true)
    return () => {
      box.remove()
      document.body.style.cursor = ''
      document.removeEventListener('mousemove', move, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [active, onPick, onBusy, panel])
}

export function FeedbackButton() {
  const { data: ctx } = useAppContext()
  const location = useLocation()
  const unseen = useUnseenBetaUpdates()
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [snapping, setSnapping] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [note, setNote] = useState('')
  const [withSnapshot, setWithSnapshot] = useState(true)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [sentNumber, setSentNumber] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)

  const onPick = useCallback((p: Picked | null) => {
    setPicking(false)
    setSnapping(false)
    if (p) setPicked(p)
    noteRef.current?.focus()
  }, [])
  const onBusy = useCallback(() => {
    setPicking(false)
    setSnapping(true)
  }, [])
  usePicker(picking, onPick, onBusy, panel)

  useEffect(() => {
    if (open) noteRef.current?.focus()
  }, [open])

  if (!ctx?.capabilities.isBetaTester) return null

  const path = location.pathname + location.search
  const send = async () => {
    setState('sending')
    try {
      // No element picked: a snapshot of the visible window instead.
      const screenshot = withSnapshot
        ? (picked?.snapshot ??
          (picked
            ? null
            : await capture({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, null)))
        : null
      const res = await apiPost<{ number: number | null }>('/api/me/feedback', {
        path,
        selector: picked?.selector ?? null,
        elementText: picked?.text ?? null,
        note,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        look: document.documentElement.dataset.look ?? null,
        screenshot,
      })
      setSentNumber(res.number)
      setState('sent')
      setNote('')
      setPicked(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setState('error')
    }
  }

  if (!open)
    return (
      <button
        type="button"
        data-feedback-ui=""
        className="bg-brand-600 hover:bg-brand-700 fixed right-4 bottom-4 z-40 inline-flex items-center gap-2.5 rounded-full py-2 pr-4 pl-2 text-sm font-semibold text-white shadow-lg transition-colors"
        onClick={() => {
          setOpen(true)
          setState('idle')
        }}
      >
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase">
          Beta
        </span>
        Testing feedback
        {unseen ? (
          <>
            <span
              className="bg-accent-500 absolute top-0 right-1 h-3 w-3 rounded-full ring-2 ring-white"
              aria-hidden="true"
            />
            <span className="sr-only"> (new updates)</span>
          </>
        ) : null}
      </button>
    )

  return (
    <div
      ref={setPanel}
      data-feedback-ui=""
      role="dialog"
      aria-labelledby="feedback-h"
      className="card fixed right-4 bottom-4 z-40 w-[min(22rem,calc(100vw-2rem))] p-4 shadow-xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !picking) setOpen(false)
      }}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 id="feedback-h" className="flex items-center gap-2 font-sans text-base font-semibold">
          <span className="bg-brand-600 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white uppercase">
            Beta
          </span>
          Testing feedback
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Close feedback"
          onClick={() => {
            setOpen(false)
            setPicking(false)
          }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="text-muted mb-3 text-xs break-all">Page: {path}</p>
      <p className="mb-3 text-xs">
        <Link to="/beta/updates" className="link" onClick={() => setOpen(false)}>
          What has changed so far
        </Link>
        {unseen ? <span className="text-accent-700 font-medium"> · new</span> : null}
      </p>

      {state === 'sent' ? (
        <Notice tone="success" className="mb-3">
          Thank you. Your feedback has been sent{sentNumber ? ` as #${sentNumber}` : ''}.
        </Notice>
      ) : null}

      <div className="mb-3">
        {snapping ? (
          <p role="status" className="text-muted text-xs">
            Taking a snapshot of the element…
          </p>
        ) : picked ? (
          <div className="border-line bg-paper rounded-md border p-2 text-xs">
            {picked.snapshot ? (
              <img
                src={picked.snapshot}
                alt={`Snapshot of the selected element: ${picked.label}`}
                className="border-line mb-2 max-h-40 w-full rounded border object-contain object-left-top"
              />
            ) : null}
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words">
                <span className="text-muted">Element: </span>
                {picked.label}
              </span>
              <button
                type="button"
                className="btn-link shrink-0 text-xs"
                onClick={() => setPicked(null)}
              >
                Clear
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-pressed={picking}
            onClick={() => setPicking((p) => !p)}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            {picking ? 'Click an element on the page (Esc to cancel)' : 'Point to an element'}
          </button>
        )}
      </div>

      <label htmlFor="feedback-note" className="label">
        Your note
      </label>
      <textarea
        id="feedback-note"
        ref={noteRef}
        className="input min-h-28 text-sm"
        value={note}
        onChange={(e) => {
          setNote(e.target.value)
          if (state === 'sent') setState('idle')
        }}
      />
      <label className="text-ink-soft mt-2 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={withSnapshot}
          onChange={(e) => setWithSnapshot(e.target.checked)}
        />
        Include a snapshot{picked ? ' of the element' : ' of this page'}
      </label>
      {state === 'error' ? (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      ) : null}
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!note.trim() || state === 'sending' || snapping}
          onClick={send}
        >
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  )
}
