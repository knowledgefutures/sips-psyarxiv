// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { authorApp } from '../../test/author-app'
import { DAILY_UPLOADS } from '../submissions/limits'

let app: ReturnType<typeof authorApp>
const start = async (user: string) =>
  (await app.call(user, 'POST', '/api/submissions', {})).json.id as string
const count = (sql: string) => (app.sqlite.prepare(sql).get() as { n: number }).n

beforeEach(() => {
  app = authorApp()
  app.addUser('ada')
  app.addUser('bea')
})

describe('manuscript uploads', () => {
  it('stores no more than a day allows, across submissions and at once', async () => {
    const ids = [await start('ada'), await start('ada')]
    const all = await Promise.all(
      Array.from({ length: DAILY_UPLOADS + 5 }, (_, i) =>
        app.upload('ada', ids[i % 2]!, `%PDF-1.7 ${i}`),
      ),
    )
    expect(all.filter((r) => r.status === 200)).toHaveLength(DAILY_UPLOADS)
    expect(all.filter((r) => r.status === 429)).toHaveLength(5)
    expect(count('SELECT count(*) AS n FROM files')).toBe(DAILY_UPLOADS)
    // Someone else's allowance is their own, and staff have none.
    expect((await app.upload('bea', await start('bea'), '%PDF-1.7 bea')).status).toBe(200)
    app.sqlite.exec(`UPDATE users SET role = 'moderator' WHERE id = 'ada'`)
    expect((await app.upload('ada', ids[0]!, '%PDF-1.7 staff')).status).toBe(200)
    app.sqlite.exec(`UPDATE users SET role = 'author' WHERE id = 'ada'`)
    app.sqlite.exec(`UPDATE events SET created_at = datetime('now', '-25 hours')`)
    expect((await app.upload('ada', ids[0]!, '%PDF-1.7 later')).status).toBe(200)
  })

  it('records each file once, with its details', async () => {
    const id = await start('ada')
    await app.upload('ada', id, '%PDF-1.7 one', 'paper.pdf')
    const e = app.sqlite
      .prepare(`SELECT actor_id, data FROM events WHERE kind = 'file_uploaded'`)
      .all() as { actor_id: string; data: string }[]
    expect(e).toHaveLength(1)
    expect(JSON.parse(e[0]!.data)).toMatchObject({ name: 'paper.pdf', size: 12, replaced: false })
    const { timeline } = (await app.call('ada', 'GET', `/api/submissions/${id}/timeline`)).json
    expect(timeline.map((t: { kind: string }) => t.kind).sort()).toEqual([
      'created',
      'file_uploaded',
    ])
  })

  it('stores a file as what it is', async () => {
    const [ada, bea] = [await start('ada'), await start('bea')]
    const bytes = '%PDF-1.7 the paper'
    expect((await app.upload('bea', bea, bytes, 'paper.txt', 'text/plain')).status).toBe(415)
    const { file } = (await app.upload('ada', ada, bytes)).json
    expect((await app.call('ada', 'GET', file.url)).headers.get('Content-Type')).toBe(
      'application/pdf',
    )
  })
})
