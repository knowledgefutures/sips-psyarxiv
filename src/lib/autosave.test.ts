import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from './api-client'
import { createSaver, SAVE_DELAY_MS, SAVE_RETRY_MS, type SaveState } from './autosave'

type Changes = { title?: string; body?: string }

function setup(send: (c: Changes) => Promise<void>) {
  const states: SaveState[] = []
  const saver = createSaver<Changes>(send, { state: (s) => states.push(s), error: () => {} })
  return { saver, states }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createSaver', () => {
  it('sends changes together a moment after the last one', async () => {
    const send = vi.fn(async () => {})
    const { saver, states } = setup(send)
    saver.change({ title: 'A' })
    saver.change({ body: 'B' })
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(send).toHaveBeenCalledExactlyOnceWith({ title: 'A', body: 'B' })
    expect(states.at(-1)).toBe('saved')
  })

  it('stops on a conflict and sends nothing more', async () => {
    const send = vi.fn(async () => {
      throw new ApiError(409, 'Someone else saved')
    })
    const { saver, states } = setup(send)
    saver.change({ title: 'A' }, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toBe('conflict')
    saver.change({ title: 'B' }, true)
    await vi.advanceTimersByTimeAsync(SAVE_RETRY_MS * 2)
    expect(send).toHaveBeenCalledOnce()
  })

  it('tries a server failure again, with what was typed since on top', async () => {
    const send = vi
      .fn<(c: Changes) => Promise<void>>()
      .mockRejectedValueOnce(new ApiError(503, 'Busy'))
      .mockResolvedValue()
    const { saver, states } = setup(send)
    saver.change({ title: 'A' }, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toBe('failed')
    saver.change({ body: 'B' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(send).toHaveBeenLastCalledWith({ title: 'A', body: 'B' })
    expect(states.at(-1)).toBe('saved')
  })

  it('leaves a refusal until the next edit', async () => {
    const send = vi.fn(async () => {
      throw new ApiError(400, 'That address is taken')
    })
    const { saver } = setup(send)
    saver.change({ title: 'A' }, true)
    await vi.advanceTimersByTimeAsync(SAVE_RETRY_MS * 2)
    expect(send).toHaveBeenCalledOnce()
    expect(saver.unsaved()).toBe(true)
  })
})
