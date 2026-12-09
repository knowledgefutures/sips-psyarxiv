import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkerEnv } from './env'

type FakeStore = { get: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> }

const ENDED = 'This promise was created by a request that has since ended, so it can never settle.'
const made: FakeStore[] = []
/** How each new client answers, in order of creation. */
let answers: ((s: FakeStore) => void)[] = []

vi.mock('@knowledgefutures/sdk/storage', () => ({
  createStorage: vi.fn(() => {
    const store: FakeStore = { get: vi.fn(), put: vi.fn() }
    answers.shift()?.(store)
    made.push(store)
    return store
  }),
}))

const { files } = await import('./storage')

let n = 0
/** A new storage URL per test, so each starts with no client in the isolate. */
const env = () =>
  ({ KF_STORAGE_URL: `https://storage-${n}.example`, APP_URL: 'https://x.example' }) as WorkerEnv

describe('files(env): a client stuck on an ended request', () => {
  beforeEach(() => {
    made.length = 0
    answers = []
    n += 1
  })

  it('reads once more on a new client and keeps that client', async () => {
    answers = [
      (s) => s.get.mockRejectedValue(new Error(ENDED)),
      (s) => s.get.mockResolvedValue('body'),
    ]
    const e = env()
    await expect(files(e).get('k')).resolves.toBe('body')
    expect(made).toHaveLength(2)
    await expect(files(e).get('k2')).resolves.toBe('body')
    expect(made).toHaveLength(2)
    expect(made[0]!.get).toHaveBeenCalledTimes(1)
    expect(made[1]!.get).toHaveBeenCalledTimes(2)
  })

  it('tries only once more', async () => {
    answers = [
      (s) => s.get.mockRejectedValue(new Error(ENDED)),
      (s) => s.get.mockRejectedValue(new Error(ENDED)),
    ]
    await expect(files(env()).get('k')).rejects.toThrow(/since ended/)
    expect(made).toHaveLength(2)
  })

  it('passes any other error through without a new client', async () => {
    answers = [(s) => s.get.mockRejectedValue(new Error('NoSuchKey'))]
    await expect(files(env()).get('k')).rejects.toThrow('NoSuchKey')
    expect(made).toHaveLength(1)
  })

  it('never retries a put', async () => {
    answers = [(s) => s.put.mockRejectedValue(new Error(ENDED))]
    await expect(files(env()).put('k', 'x')).rejects.toThrow(/since ended/)
    expect(made).toHaveLength(1)
  })

  it('reads once more on the same client when storage asks to try again', async () => {
    const busy = 'get osf/x/r1: InternalError — We encountered an internal error. Please try again.'
    answers = [(s) => s.get.mockRejectedValueOnce(new Error(busy)).mockResolvedValue('body')]
    await expect(files(env()).get('k')).resolves.toBe('body')
    expect(made).toHaveLength(1)
    expect(made[0]!.get).toHaveBeenCalledTimes(2)
  })

  it('reads once more when the storage service answers 500', async () => {
    const busy = 'the storage service answered 500: internal error'
    answers = [(s) => s.get.mockRejectedValueOnce(new Error(busy)).mockResolvedValue('body')]
    await expect(files(env()).get('k')).resolves.toBe('body')
    expect(made[0]!.get).toHaveBeenCalledTimes(2)
  })

  it('does not retry an object storage cannot read (520)', async () => {
    answers = [(s) => s.get.mockRejectedValue(new Error('get osf/jtr78_v1/r2: 520'))]
    await expect(files(env()).get('k')).rejects.toThrow('520')
    expect(made[0]!.get).toHaveBeenCalledTimes(1)
  })
})
