/**
 * Beta feedback: a button in the bottom-right corner for beta testers. It records the page,
 * optionally an element the tester points to, and their note. Admins review the notes under
 * Admin, Feedback.
 */
import { Crosshair, MessageSquare, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { apiPost } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'

import { Notice } from './ui'

interface Picked {
  selector: string
  text: string
  label: string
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

function describe(el: Element): Picked {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const role = el.getAttribute('aria-label') ?? el.tagName.toLowerCase()
  return { selector: selectorFor(el), text, label: text ? `${role}: “${text.slice(0, 60)}”` : role }
}

/** Pointing mode: outline whatever is under the cursor; a click picks it, Escape cancels. */
function usePicker(active: boolean, onPick: (p: Picked | null) => void, panel: HTMLElement | null) {
  useEffect(() => {
    if (!active) return
    const box = document.createElement('div')
    box.setAttribute('aria-hidden', 'true')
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
      onPick(describe(e.target))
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
  }, [active, onPick, panel])
}

export function FeedbackButton() {
  const { data: ctx } = useAppContext()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)

  const onPick = useCallback((p: Picked | null) => {
    setPicking(false)
    if (p) setPicked(p)
    noteRef.current?.focus()
  }, [])
  usePicker(picking, onPick, panel)

  useEffect(() => {
    if (open) noteRef.current?.focus()
  }, [open])

  if (!ctx?.capabilities.isBetaTester) return null

  const path = location.pathname + location.search
  const send = async () => {
    setState('sending')
    try {
      await apiPost('/api/me/feedback', {
        path,
        selector: picked?.selector ?? null,
        elementText: picked?.text ?? null,
        note,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        look: document.documentElement.dataset.look ?? null,
      })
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
        className="btn btn-primary fixed right-4 bottom-4 z-40 shadow-lg"
        onClick={() => {
          setOpen(true)
          setState('idle')
        }}
      >
        <MessageSquare className="h-4 w-4" aria-hidden="true" /> Feedback
      </button>
    )

  return (
    <div
      ref={setPanel}
      role="dialog"
      aria-labelledby="feedback-h"
      className="card fixed right-4 bottom-4 z-40 w-[min(22rem,calc(100vw-2rem))] p-4 shadow-xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !picking) setOpen(false)
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="feedback-h" className="font-sans text-base font-semibold">
          Send feedback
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

      {state === 'sent' ? (
        <Notice tone="success" className="mb-3">
          Thank you. Your feedback has been sent.
        </Notice>
      ) : null}

      <div className="mb-3">
        {picked ? (
          <div className="border-line bg-paper flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-xs">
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
      {state === 'error' ? (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      ) : null}
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!note.trim() || state === 'sending'}
          onClick={send}
        >
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  )
}
