// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { authorApp } from '../../test/author-app'

let app: ReturnType<typeof authorApp>
let id: string

const title = () =>
  (app.sqlite.prepare('SELECT title FROM preprints').get() as { title: string } | undefined)?.title
const review = async () => (await app.call('mod', 'GET', `/api/moderation/submissions/${id}`)).json
const decide = (body: object, path = 'decision') =>
  app.call('mod', 'POST', `/api/moderation/submissions/${id}/${path}`, {
    message: 'Hello',
    ...body,
  })

beforeEach(async () => {
  app = authorApp()
  app.addUser('ada')
  id = (await app.call('ada', 'POST', '/api/submissions', {})).json.id
  await app.complete('ada', id, 'First')
  expect((await app.submit('ada', id)).status).toBe(200)
})

describe('accepting a submission', () => {
  it('publishes the content the moderator opened', async () => {
    const seen = await review()
    await app.call('mod', 'POST', `/api/moderation/submissions/${id}/claim`)
    // Taken back and sent again as it was: nothing to review anew.
    await app.call('ada', 'POST', `/api/submissions/${id}/retract`)
    await app.submit('ada', id)
    expect((await decide({ action: 'accept', contentKey: seen.contentKey })).status).toBe(200)
    expect(title()).toBe('First')
  })

  it('asks for a reload when the content differs, and leaves the submission as it was', async () => {
    const changes = [
      () => app.call('ada', 'PATCH', `/api/submissions/${id}`, { title: 'Second' }),
      () => app.upload('ada', id, '%PDF-1.7 another file'),
      () =>
        app.call('ada', 'PUT', `/api/submissions/${id}/authors`, {
          authors: [{ familyName: 'Someone', email: 'else@x.org' }],
        }),
    ]
    app.sqlite.exec(`UPDATE users SET role = 'moderator' WHERE id = 'ada'`)
    for (const change of changes) {
      const seen = await review()
      await app.call('ada', 'POST', `/api/submissions/${id}/retract`)
      expect((await change()).status).toBe(200)
      expect((await app.submit('ada', id)).status).toBe(200)
      const res = await decide({ action: 'accept', contentKey: seen.contentKey })
      expect([res.status, res.json.error]).toEqual([409, expect.stringMatching(/Reload/)])
      expect((await review()).submission.state).toBe('pending')
      expect(title()).toBeUndefined()
    }
    expect((await app.accept(id)).status).toBe(200)
    expect(title()).toBe('Second')
  })

  it('needs the key of the content shown; other decisions do not', async () => {
    expect((await decide({ action: 'accept' })).status).toBe(409)
    expect((await decide({ action: 'reject' })).status).toBe(200)
  })

  it('checks the content when a revisions request becomes an accept', async () => {
    await decide({ action: 'request_revisions' })
    const seen = await review()
    await app.call('ada', 'PATCH', `/api/submissions/${id}`, { title: 'Second' })
    const change = (contentKey: string) =>
      decide({ action: 'accept', note: 'Meant to accept', contentKey }, 'change-decision')
    expect((await change(seen.contentKey)).status).toBe(409)
    expect(title()).toBeUndefined()
    expect((await change((await review()).contentKey)).status).toBe(200)
    expect(title()).toBe('Second')
  })
})
