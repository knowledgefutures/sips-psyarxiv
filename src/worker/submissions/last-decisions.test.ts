// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { db } from '../db'
import type { WorkerEnv } from '../env'
import { lastDecision, lastDecisions } from './load'

let d1: D1Database

const event = (id: string, entity: string, toState: string | null, message: string, at: string) =>
  d1
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, kind, to_state, public_message, created_at)
       VALUES (?, 'submission', ?, 'decision', ?, ?, ?)`,
    )
    .bind(id, entity, toState, message, at)
    .run()

beforeEach(async () => {
  ;({ d1 } = createTestD1())
  // s1: revisions requested, then accepted; a later note that is no decision.
  await event('e1', 's1', 'revisions_requested', 'Add the authors', '2026-01-01 00:00:00')
  await event('e2', 's1', 'accepted', 'Accepted', '2026-01-05 00:00:00')
  await event('e3', 's1', null, 'A note', '2026-01-09 00:00:00')
  // s2: rejected. s3: only a submit, no decision. s4 is another kind of entity's.
  await event('e4', 's2', 'rejected', 'Out of scope', '2025-06-01 00:00:00')
  await event('e5', 's3', 'pending', 'Submitted', '2025-06-01 00:00:00')
  await d1
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, kind, to_state, public_message, created_at)
       VALUES ('e6', 'preprint', 's4', 'decision', 'accepted', 'Other', '2026-02-01 00:00:00')`,
    )
    .run()
})

describe('lastDecisions', () => {
  it('gives what lastDecision gives, for every submission at once', async () => {
    const ids = ['s1', 's2', 's3', 's4']
    const many = await lastDecisions(d1, ids)
    const d = db({ env: { DB: d1 } as WorkerEnv })
    for (const id of ids) expect(many.get(id) ?? null).toEqual(await lastDecision(d, id))
    expect(many.get('s1')?.message).toBe('Accepted')
    expect([...many.keys()].sort()).toEqual(['s1', 's2'])
  })

  it('reads nothing for no ids', async () => {
    expect((await lastDecisions(d1, [])).size).toBe(0)
  })
})
