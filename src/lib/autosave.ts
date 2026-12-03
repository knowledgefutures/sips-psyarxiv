/**
 * Saving as someone types: changes go a moment after the last one, one request at a time, and
 * changes made while a save is in flight wait for it and go in the next. A refusal (a 4xx) waits
 * for the next edit; a failure on our side or of the network is tried again. A 409 means someone
 * else saved first: saving stops, so their work is not overwritten.
 */
import { ApiError } from './api-client'

export type SaveState = 'saved' | 'waiting' | 'saving' | 'failed' | 'conflict'

export const SAVE_DELAY_MS = 800
export const SAVE_RETRY_MS = 5000

export interface Saver<C> {
  /** Queue changes; `now` sends them without waiting for more. */
  change: (changes: C, now?: boolean) => void
  /** Send what is queued, after any save in flight. */
  flush: () => Promise<void>
  /** A save is in flight or changes are queued. */
  unsaved: () => boolean
}

export function createSaver<C extends object>(
  send: (changes: C) => Promise<void>,
  on: { state: (s: SaveState) => void; error: (message: string | null) => void },
): Saver<C> {
  let pending = {} as C
  let inFlight: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const hasPending = () => Object.keys(pending).length > 0

  async function save(changes: C) {
    try {
      await send(changes)
      on.error(null)
      on.state(hasPending() ? 'waiting' : 'saved')
    } catch (err) {
      // Put them back, under anything typed since.
      pending = { ...changes, ...pending }
      const status = err instanceof ApiError ? err.statusCode : 0
      on.error(err instanceof Error ? err.message : 'Your changes could not be saved.')
      if (status === 409) {
        stopped = true
        on.state('conflict')
        return
      }
      on.state('failed')
      if (status === 0 || status >= 500) timer = setTimeout(() => void flush(), SAVE_RETRY_MS)
    }
  }

  async function flush(): Promise<void> {
    clearTimeout(timer)
    while (inFlight) await inFlight
    if (stopped || !hasPending()) return
    const changes = pending
    pending = {} as C
    on.state('saving')
    inFlight = save(changes)
    await inFlight
    inFlight = null
  }

  function change(c: C, now = false) {
    if (stopped) return
    Object.assign(pending, c)
    on.state('waiting')
    clearTimeout(timer)
    if (now) void flush()
    else timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
  }

  return { change, flush, unsaved: () => !!inFlight || hasPending() }
}
