import { describe, expect, it } from 'vitest'

import { countedPath, pageCounter, subjectFor } from './gauge'

describe('countedPath', () => {
  it.each([
    '/',
    '/search',
    '/subjects',
    '/subjects/abc123',
    '/preprint/7hcjw/v2',
    '/preprint/7hcjw/v2.1',
    '/authors/xyz9',
    '/stats',
    '/about',
    '/about/accessibility',
    '/about/workflow',
    '/about/policies',
    '/about/faq',
    '/api',
    '/api/osf',
    '/help/search',
    '/news',
    '/news/launch',
    '/search/',
    '/about/',
  ])('counts %s', (path) => expect(countedPath(path)).toBe(true))

  it.each([
    '/staff',
    '/staff/submissions/s123',
    '/staff/preprints/7hcjw',
    '/moderation/preprint/7hcjw',
    '/admin',
    '/submit',
    '/submit/new',
    '/submit/s123',
    '/my',
    '/my/s123',
    '/my/withdraw/7hcjw',
    '/account',
    '/login',
    '/auth/login',
    '/feedback/updates',
    '/beta/updates',
    '/blog/launch',
    // Redirects to a version, which is counted instead.
    '/preprint/7hcjw',
    '/7hcjw',
    '/preprint/7hcjw/latest',
    '/preprint/7hcjw/v2/files',
    '/no-such-page',
    '/searching',
    '/about/team',
  ])('does not count %s', (path) => expect(countedPath(path)).toBe(false))
})

describe('subjectFor', () => {
  it('names the version a preprint page shows', () => {
    expect(subjectFor('/preprint/7hcjw/v2')).toBe('preprint:7hcjw_v2')
    expect(subjectFor('/preprint/7hcjw/v2/')).toBe('preprint:7hcjw_v2')
    expect(subjectFor('/preprint/7hcjw/v2.1')).toBe('preprint:7hcjw_v2')
  })

  it('has none for other pages', () => {
    expect(subjectFor('/')).toBeNull()
    expect(subjectFor('/preprint/7hcjw')).toBeNull()
    expect(subjectFor('/authors/xyz9')).toBeNull()
    expect(subjectFor('/staff/preprints/7hcjw')).toBeNull()
  })
})

function fake() {
  const calls: string[] = []
  const count = pageCounter({
    load: () => calls.push('load'),
    track: () => calls.push('track'),
    setSubject: (s) => calls.push(`subject ${s}`),
  })
  return { calls, count }
}

describe('pageCounter', () => {
  it('loads the script on the first page and tracks later ones', () => {
    const { calls, count } = fake()
    count('/')
    count('/preprint/7hcjw/v2')
    count('/search')
    expect(calls).toEqual([
      'subject null',
      'load',
      'subject preprint:7hcjw_v2',
      'track',
      'subject null',
      'track',
    ])
  })

  it('counts a path once until the path changes', () => {
    const { calls, count } = fake()
    count('/search')
    count('/search')
    count('/search/')
    expect(calls).toEqual(['subject null', 'load'])
  })

  it('never counts private pages, and clears the subject on them', () => {
    const { calls, count } = fake()
    count('/preprint/7hcjw/v2')
    count('/staff/submissions/s123')
    count('/submit/s123')
    expect(calls).toEqual(['subject preprint:7hcjw_v2', 'load', 'subject null', 'subject null'])
  })

  it('loads the script on the first counted page after private ones', () => {
    const { calls, count } = fake()
    count('/staff')
    count('/my/s123')
    count('/about')
    count('/stats')
    expect(calls).toEqual([
      'subject null',
      'subject null',
      'subject null',
      'load',
      'subject null',
      'track',
    ])
  })

  it('counts a page again after leaving it', () => {
    const { calls, count } = fake()
    count('/about')
    count('/staff')
    count('/about')
    expect(calls.filter((c) => !c.startsWith('subject'))).toEqual(['load', 'track'])
  })

  it('does not count a redirect on the way to a version', () => {
    const { calls, count } = fake()
    count('/')
    count('/preprint/7hcjw')
    count('/preprint/7hcjw/v3')
    expect(calls.filter((c) => !c.startsWith('subject'))).toEqual(['load', 'track'])
  })
})
