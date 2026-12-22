import { afterEach, describe, expect, it, vi } from 'vitest'

import { orcidGet } from './orcid-api'
import { searchOrcid } from './submissions/orcid-search'
import { orcidAuthor } from './submissions/people'

const ID = '0000-0002-1825-0097'

/** Stand in for ORCID; returns what each request asked for and the Authorization it carried. */
function orcid(answer: (auth: string | null) => Response) {
  const asked: { url: string; auth: string | null }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const auth = new Headers(init.headers).get('Authorization')
    asked.push({ url, auth })
    return answer(auth)
  })
  return asked
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('orcidGet', () => {
  it('sends the token, so reads count against our client', async () => {
    const asked = orcid(() => Response.json({}))
    expect((await orcidGet({ ORCID_READ_TOKEN: 'tok\n' }, `/${ID}/works`)).status).toBe(200)
    expect(asked).toEqual([{ url: `https://pub.orcid.org/v3.0/${ID}/works`, auth: 'Bearer tok' }])
  })

  it('reads anonymously without one', async () => {
    const asked = orcid(() => Response.json({}))
    await orcidGet({}, `/${ID}/works`)
    expect(asked.map((a) => a.auth)).toEqual([null])
  })

  it('tries once without a token ORCID refuses, and says so in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const asked = orcid((auth) => (auth ? new Response('{}', { status: 401 }) : Response.json({})))
    expect((await orcidGet({ ORCID_READ_TOKEN: 'old' }, `/${ID}/works`)).status).toBe(200)
    expect(asked.map((a) => a.auth)).toEqual(['Bearer old', null])
    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls[0]!.join(' ')).not.toContain('old')
  })

  it('does not repeat a 429', async () => {
    const asked = orcid(() => new Response('', { status: 429 }))
    expect((await orcidGet({ ORCID_READ_TOKEN: 'tok' }, `/${ID}/works`)).status).toBe(429)
    expect(asked).toHaveLength(1)
  })
})

describe('the Authors step', () => {
  it('sends the token on a search and on a record', async () => {
    const asked = orcid(() => Response.json({}))
    await searchOrcid({ ORCID_READ_TOKEN: 'tok' }, 'Josiah Carberry')
    await orcidAuthor({ ORCID_READ_TOKEN: 'tok' }, ID)
    expect(asked.map((a) => new URL(a.url).pathname)).toEqual([
      '/v3.0/expanded-search/',
      `/v3.0/${ID}/person`,
      `/v3.0/${ID}/employments`,
    ])
    expect(asked.every((a) => a.auth === 'Bearer tok')).toBe(true)
  })
})
