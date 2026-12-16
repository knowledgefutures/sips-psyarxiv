// @vitest-environment node
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import * as schema from '~/db/schema'

import { createTestD1 } from '../../test/d1-sqlite'
import { db } from '../db'
import type { WorkerEnv } from '../env'
import { HttpError } from '../http'
import { editable, editBatch } from './editable'

function setup(state: string) {
  const { d1, sqlite } = createTestD1()
  sqlite.exec(`
    INSERT INTO users (id, email, name) VALUES ('ada', 'ada@x.org', 'Ada');
    INSERT INTO submissions (id, submitter_id, state, title, updated_at)
      VALUES ('s1', 'ada', '${state}', 'Old', '2026-01-01 00:00:00');
    INSERT INTO submission_authors (id, submission_id, position, name) VALUES ('a1', 's1', 0, 'Ada');`)
  return { d: db({ env: { DB: d1 } as unknown as WorkerEnv }), sqlite }
}

const replaceAuthors = (d: ReturnType<typeof setup>['d']) => [
  d.delete(schema.submissionAuthors).where(eq(schema.submissionAuthors.submissionId, 's1')),
  d
    .insert(schema.submissionAuthors)
    .values({ submissionId: 's1', position: 0, name: 'Someone else' }),
]

describe('editBatch', () => {
  it('writes while the submission is a draft or back for revisions', async () => {
    for (const state of ['draft', 'revisions_requested']) {
      const { d, sqlite } = setup(state)
      await editBatch(d, 's1', replaceAuthors(d))
      expect(sqlite.prepare(`SELECT name FROM submission_authors`).all()).toEqual([
        { name: 'Someone else' },
      ])
      const row = sqlite.prepare(`SELECT updated_at FROM submissions`).get() as {
        updated_at: string
      }
      expect(row.updated_at > '2026-01-01 00:00:00').toBe(true)
    }
  })

  it('changes nothing, and answers 409, once it has been submitted', async () => {
    const { d, sqlite } = setup('pending')
    const err = await editBatch(d, 's1', replaceAuthors(d)).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect((err as HttpError).status).toBe(409)
    expect(sqlite.prepare(`SELECT name FROM submission_authors`).all()).toEqual([{ name: 'Ada' }])
    expect(sqlite.prepare(`SELECT updated_at FROM submissions`).get()).toEqual({
      updated_at: '2026-01-01 00:00:00',
    })
  })
})

describe('editable', () => {
  it('matches only an editable submission', async () => {
    for (const [state, n] of [
      ['draft', 1],
      ['pending', 0],
      ['accepted', 0],
    ] as const) {
      const { d } = setup(state)
      const saved = await d
        .update(schema.submissions)
        .set({ title: 'New' })
        .where(editable('s1'))
        .returning({ id: schema.submissions.id })
      expect(saved).toHaveLength(n)
    }
  })
})
