// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { authorApp } from '../../test/author-app'

let app: ReturnType<typeof authorApp>

/**
 * Submissions decided here: t rejected and flagged tricky, r declined with its flag resolved,
 * a rejected and its appeal turned down, g rejected, reopened on appeal (flagged) and accepted,
 * o rejected on OSF with no flag. m1 decided t and g.
 */
beforeEach(() => {
  app = authorApp()
  app.addUser('m1', 'moderator')
  app.addUser('m2', 'moderator')
  app.sqlite.exec(`
    INSERT INTO submissions (id, submitter_id, state, title, source, appeal_state) VALUES
      ('t', 'u1', 'rejected', 'Tricky paper', 'native', NULL),
      ('r', 'u1', 'declined', 'Resolved paper', 'native', NULL),
      ('a', 'u1', 'rejected', 'Appealed paper', 'native', 'denied'),
      ('g', 'u1', 'accepted', 'Granted paper', 'native', NULL),
      ('o', 'osf:x', 'rejected', 'OSF paper', 'osf', NULL);
    INSERT INTO submission_flags (id, submission_id, kind, value, created_by, resolved_at) VALUES
      ('f1', 't', 'tricky', NULL, 'm1', NULL),
      ('f2', 't', 'language', 'de', 'm1', NULL),
      ('f3', 'r', 'tricky', NULL, 'm1', '2026-12-02 10:00:00'),
      ('f4', 'g', 'appeal', NULL, 'm1', NULL);
    INSERT INTO events (id, entity_type, entity_id, actor_id, kind, to_state, data, created_at) VALUES
      ('e1', 'submission', 't', 'm1', 'reject', 'rejected', '{}', '2026-12-01 10:00:00'),
      ('e2', 'submission', 'r', 'm2', 'decline', 'declined', '{}', '2026-12-02 10:00:00'),
      ('e3', 'submission', 'a', 'm2', 'reject', 'rejected', '{}', '2026-12-03 10:00:00'),
      ('e4', 'submission', 'g', 'm1', 'reject', 'rejected', '{}', '2026-12-04 10:00:00'),
      ('e5', 'submission', 'g', 'm1', 'accept', 'accepted', '{}', '2026-12-05 10:00:00'),
      ('e6', 'submission', 'o', NULL, 'osf_reject', 'rejected', '{"source":"osf"}', '2026-11-01 10:00:00');
  `)
})

const list = async (query = '') =>
  (await app.call('m1', 'GET', `/api/moderation/decisions?${query}`)).json
const ids = async (query: string) => {
  const res = await list(query)
  // The pager's total follows the filters as the rows do.
  expect(res.total).toBe(res.results.length)
  return res.results.map((r: { id: string }) => r.id)
}

describe('flags in Decisions', () => {
  it('stay on a decided submission; resolved ones are left out', async () => {
    const rows = Object.fromEntries(
      (await list()).results.map((r: { id: string }) => [r.id, r]),
    ) as Record<string, { flags: { kind: string; value: string | null }[]; appeal: string | null }>
    expect(rows['e1']!.flags.map((f) => [f.kind, f.value])).toEqual([
      ['tricky', null],
      ['language', 'de'],
    ])
    expect(rows['e2']!.flags).toEqual([])
    expect(rows['e3']!).toMatchObject({ flags: [], appeal: 'denied' })
    expect(rows['e6']!.flags).toEqual([])
  })

  it('filter by one kind, or any', async () => {
    expect(await ids('flag=tricky')).toEqual(['e1'])
    expect(await ids('flag=training')).toEqual([])
    expect(await ids('flag=any')).toEqual(['e5', 'e4', 'e3', 'e1'])
    expect((await app.call('m1', 'GET', '/api/moderation/decisions?flag=nope')).status).toBe(400)
  })

  it('Appeal takes the granted and the turned down', async () => {
    expect(await ids('flag=appeal')).toEqual(['e5', 'e4', 'e3'])
    expect(await ids('flag=appeal&outcome=rejected')).toEqual(['e4', 'e3'])
  })

  it('combine with the other filters, and the counts follow', async () => {
    expect(await ids('flag=any&moderator=m1')).toEqual(['e5', 'e4', 'e1'])
    expect(await ids('flag=any&q=Tricky')).toEqual(['e1'])
    expect(await ids('flag=any&year=2025')).toEqual([])
    expect(await ids('flag=any&source=osf')).toEqual([])
    expect((await list('flag=any')).counts).toMatchObject({ accepted: 1, rejected: 3, declined: 0 })
  })
})

describe('Declined in Decisions', () => {
  it('is its own outcome, apart from Rejected', async () => {
    expect(await ids('outcome=declined')).toEqual(['e2'])
    expect(await ids('outcome=rejected')).toEqual(['e4', 'e3', 'e1', 'e6'])
    expect((await list()).counts).toMatchObject({ rejected: 4, declined: 1 })
  })
})
