import { describe, expect, it } from 'vitest'

import type { MyPreprintRow, MySubmissionRow } from '~/shared/submission'

import { acceptedByPreprint, matches, shown, toItems } from './_items'

const sub = (o: Partial<MySubmissionRow> & Pick<MySubmissionRow, 'id' | 'state'>) =>
  ({
    title: o.id,
    version: 1,
    preprintId: null,
    createdAt: '2026-01-01 00:00:00',
    updatedAt: '2026-01-01 00:00:00',
    submittedAt: null,
    decidedAt: null,
    lastMessage: null,
    ...o,
  }) as MySubmissionRow

const pre = (o: Partial<MyPreprintRow> & Pick<MyPreprintRow, 'id'>) =>
  ({
    title: o.id,
    state: 'published',
    source: 'native',
    currentVersion: 1,
    firstPostedAt: '2020-01-01 00:00:00',
    versionPostedAt: '2020-01-01 00:00:00',
    doi: null,
    publicationDoi: null,
    tags: [],
    openSubmissionId: null,
    withdrawal: null,
    managesAccess: false,
    ...o,
  }) as MyPreprintRow

const subs = [
  sub({ id: 'd1', state: 'draft', updatedAt: '2026-11-28 10:00:00' }),
  sub({ id: 'r1', state: 'revisions_requested', decidedAt: '2026-11-27 10:00:00' }),
  sub({ id: 'p1', state: 'pending', submittedAt: '2026-12-01 10:00:00' }),
  sub({ id: 'a1', state: 'accepted', preprintId: 'abc12', decidedAt: '2019-03-01 00:00:00' }),
  sub({ id: 'a2', state: 'accepted', preprintId: 'abc12', version: 2, source: 'osf' }),
  sub({ id: 'a3', state: 'accepted', preprintId: 'gone1' }),
  sub({ id: 'x1', state: 'rejected', source: 'osf', title: 'Course syllabus' }),
  sub({ id: 'c1', state: 'canceled' }),
]
const preprints = [
  pre({ id: 'abc12', title: 'Sleep and memory', versionPostedAt: '2026-06-01 00:00:00' }),
  pre({ id: 'wd001', state: 'withdrawn', title: 'Attentional blink' }),
]

describe('My preprints items', () => {
  const items = toItems(subs, preprints)
  const ids = (tab: Parameters<typeof shown>[1], q = '', sort: 'recent' | 'title' = 'recent') =>
    shown(items, tab, q, sort).map((i) => i.id)

  it('leaves out accepted submissions whose preprint is listed', () => {
    expect(items.map((i) => i.id)).not.toContain('a1')
    expect(items.map((i) => i.id)).not.toContain('a2')
    // One whose preprint isn't listed stays, under Posted.
    expect(ids('posted')).toContain('a3')
  })

  it('puts each record under one stage', () => {
    expect(ids('drafts')).toEqual(['d1'])
    expect(ids('progress')).toEqual(['p1', 'r1'])
    expect(ids('past').sort()).toEqual(['c1', 'x1'])
    expect(ids('posted')).toEqual(expect.arrayContaining(['abc12', 'wd001']))
    expect(ids('all')).toHaveLength(items.length)
  })

  it('sorts by last activity, newest first, or by title', () => {
    expect(ids('all').slice(0, 3)).toEqual(['p1', 'd1', 'r1'])
    expect(ids('posted', '', 'title')[0]).toBe('a3')
    expect(shown(items, 'posted', '', 'title').at(-1)?.id).toBe('abc12')
  })

  it('searches title words in any order, and preprint ids', () => {
    expect(ids('all', 'memory sleep')).toEqual(['abc12'])
    expect(ids('all', 'ABC12')).toEqual(['abc12'])
    expect(ids('all', 'syllabus')).toEqual(['x1'])
    expect(matches(items[0]!, '   ')).toBe(true)
  })

  it('dates a resubmission by its submit, not the decision before it', () => {
    const [item] = toItems(
      [
        sub({
          id: 'rs',
          state: 'pending',
          decidedAt: '2026-01-01 00:00:00',
          submittedAt: '2026-03-01 00:00:00',
          updatedAt: '2026-10-18 00:00:00',
        }),
      ],
      [],
    )
    expect(new Date(item!.at).toISOString().slice(0, 10)).toBe('2026-03-01')
  })

  it('keys submissions and preprints apart when their ids match', () => {
    const both = toItems([sub({ id: 'same1', state: 'draft' })], [pre({ id: 'same1' })])
    expect(new Set(both.map((i) => i.key)).size).toBe(2)
  })

  it('lists accepted submissions by preprint, latest version first', () => {
    expect(
      acceptedByPreprint(subs)
        .get('abc12')
        ?.map((s) => s.id),
    ).toEqual(['a2', 'a1'])
  })
})
