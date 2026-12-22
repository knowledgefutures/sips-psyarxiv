// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { authorApp } from '../../test/author-app'

/** An OSF-era preprint `qup53`: ada its admin, grace who can edit, rob who can view. */
let app: ReturnType<typeof authorApp>

type Person = { id: string; name: string; access: string; admin?: boolean; email: string | null }

const people = async (user = 'ada'): Promise<Person[]> =>
  (await app.call(user, 'GET', '/api/submissions/preprints/qup53/people')).json.people
const named = async (name: string) => (await people()).find((p) => p.name === name)!
const setAccess = (user: string, id: string, access: string) =>
  app.call(user, 'PUT', '/api/submissions/preprints/qup53/people', { people: [{ id, access }] })
const keywords = (user: string, word: string) =>
  app.call(user, 'PUT', '/api/submissions/preprints/qup53/keywords', { keywords: [word] })
const startVersion = (user: string) =>
  app.call(user, 'POST', '/api/submissions', { version: 'qup53' })
const state = (id: string) =>
  (app.sqlite.prepare('SELECT state FROM submissions WHERE id = ?').get(id) as { state: string })
    .state
const authors = (user: string, id: string, list: object[]) =>
  app.call(user, 'PUT', `/api/submissions/${id}/authors`, { authors: list })

/** ada's version 2, accepted, with every author or only herself. */
async function acceptVersion(everyone: boolean) {
  const { id } = (await startVersion('ada')).json
  await app.complete('ada', id, 'Version 2')
  const { json } = await app.call('ada', 'GET', `/api/submissions/${id}`)
  await authors(
    'ada',
    id,
    everyone ? json.authors : json.authors.filter((a: { userId: string }) => a.userId === 'ada'),
  )
  expect((await app.submit('ada', id)).status).toBe(200)
  expect((await app.accept(id)).status).toBe(200)
}

beforeEach(() => {
  app = authorApp()
  for (const u of ['ada', 'grace', 'rob']) app.addUser(u)
  app.sqlite.exec(`
    INSERT INTO preprints (id, seq, title, abstract, source, current_version, license_id)
      VALUES ('qup53', 1, 'Q', 'About Q', 'osf', 1, 'cc-by-4.0');
    INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id)
      VALUES ('qup53_v1', 'qup53', 1, 'Q', 'qup53_v1');
    INSERT INTO people (id, name, family_name, user_id) VALUES
      ('osf:ada', 'Ada', 'Ada', 'ada'), ('osf:gra', 'Grace', 'Grace', 'grace'),
      ('osf:rob', 'Rob', 'Rob', 'rob');
    INSERT INTO preprint_authors (preprint_id, person_id, position) VALUES
      ('qup53', 'osf:ada', 0), ('qup53', 'osf:gra', 1), ('qup53', 'osf:rob', 2);
    INSERT INTO preprint_permissions VALUES
      ('qup53', 'osf:ada', 'admin'), ('qup53', 'osf:gra', 'write'), ('qup53', 'osf:rob', 'read');
  `)
})

describe('access after a version made here', () => {
  it('shows what each contributor may do, and changes it', async () => {
    await acceptVersion(true)
    expect((await people()).map((p) => [p.name, p.access, !!p.admin])).toEqual([
      ['Ada', 'edit', true],
      ['Grace', 'edit', false],
      ['Rob', 'view', false],
    ])
    expect((await keywords('grace', 'one')).status).toBe(200)

    const { id } = await named('Grace')
    expect((await setAccess('ada', id, 'view')).status).toBe(200)
    expect((await named('Grace')).access).toBe('view')
    expect((await keywords('grace', 'two')).status).toBe(404)
    expect((await startVersion('grace')).status).toBe(403)
    expect((await setAccess('grace', id, 'edit')).status).toBe(404)

    await setAccess('ada', id, 'edit')
    expect((await keywords('grace', 'three')).status).toBe(200)
    // An admin's access is not a co-author's to change.
    await setAccess('grace', (await named('Ada')).id, 'view')
    expect((await keywords('ada', 'four')).status).toBe(200)
  })

  it('lists and changes contributors who are not on the version', async () => {
    await acceptVersion(false)
    expect((await people()).map((p) => [p.name, p.access])).toEqual([
      ['Ada', 'edit'],
      ['Grace', 'edit'],
      ['Rob', 'view'],
    ])
    expect((await setAccess('ada', 'osf:gra', 'view')).status).toBe(200)
    expect((await keywords('grace', 'two')).status).toBe(404)
    await setAccess('ada', 'osf:gra', 'edit')
    expect((await keywords('grace', 'three')).status).toBe(200)
    const mine = (await app.call('ada', 'GET', '/api/submissions')).json
    expect(mine.preprints[0].managesAccess).toBe(true)
  })

  it('reaches the open new version by account, whatever address is on it', async () => {
    await acceptVersion(true)
    const { id: person } = await named('Grace')
    await setAccess('ada', person, 'edit')
    app.sqlite.exec(`UPDATE users SET email = 'new@account.org' WHERE id = 'grace'`)
    const { id } = (await startVersion('ada')).json
    const { json } = await app.call('ada', 'GET', `/api/submissions/${id}`)
    await authors(
      'ada',
      id,
      json.authors.map((a: { userId: string }) => ({
        ...a,
        access: a.userId === 'grace' ? 'edit' : 'view',
      })),
    )
    const rename = () => app.call('grace', 'PATCH', `/api/submissions/${id}`, { title: 'Mine' })
    expect((await rename()).status).toBe(200)
    await setAccess('ada', person, 'view')
    expect((await rename()).status).toBe(404)
    expect(state(id)).toBe('draft')
  })
})

describe("co-authors' account addresses", () => {
  it('are kept on the entry and shown only to their owner and staff', async () => {
    const { id } = (await startVersion('grace')).json
    await app.complete('grace', id, 'Version 2')
    const read = async (user: string) =>
      (await app.call(user, 'GET', `/api/submissions/${id}`)).json
    const saved = await authors('grace', id, (await read('grace')).authors)
    expect(saved.json.missing).toEqual([])
    expect(
      saved.json.authors.map((a: { email: string; emailOnFile?: boolean }) => [
        a.email,
        a.emailOnFile,
      ]),
    ).toEqual([
      [null, true],
      ['grace@account.org', undefined],
      [null, true],
    ])
    const kept = app.sqlite
      .prepare(
        'SELECT email, user_id FROM submission_authors WHERE submission_id = ? ORDER BY position',
      )
      .all(id)
    expect(kept).toEqual(
      ['ada', 'grace', 'rob'].map((u) => ({ email: `${u}@account.org`, user_id: u })),
    )

    expect((await app.submit('grace', id)).status).toBe(200)
    const seen = await read('rob')
    expect(seen.authors.map((a: { email: string | null }) => a.email)).toEqual([
      null,
      null,
      'rob@account.org',
    ])
    expect((await app.accept(id)).status).toBe(200)
    expect((await people('grace')).map((p) => p.email)).toEqual([null, 'grace@account.org', null])
    const review = (await app.call('mod', 'GET', `/api/moderation/submissions/${id}`)).json
    expect(review.authors[0].email).toBe('ada@account.org')
  })

  it('leave an address typed for someone with no account as it was typed', async () => {
    const { id } = (await startVersion('grace')).json
    const saved = await authors('grace', id, [{ familyName: 'New', email: 'new@lab.org' }])
    expect(saved.json.authors[0].email).toBe('new@lab.org')
  })
})

describe('a new version someone else started', () => {
  it('is canceled when they can no longer update the preprint', async () => {
    const { id } = (await startVersion('grace')).json
    expect((await startVersion('ada')).status).toBe(409)
    await setAccess('ada', 'osf:gra', 'view')
    expect(state(id)).toBe('canceled')
    expect((await startVersion('ada')).status).toBe(201)
    const { timeline } = (await app.call('grace', 'GET', `/api/submissions/${id}/timeline`)).json
    expect(timeline.at(-1)).toMatchObject({ kind: 'canceled', actor: null })
  })

  it('holds their access until someone who may cancel it does', async () => {
    app.sqlite.exec(
      `UPDATE preprint_permissions SET permission = 'write' WHERE person_id = 'osf:rob'`,
    )
    await acceptVersion(true)
    const { id } = (await startVersion('grace')).json
    const person = (await named('Grace')).id
    expect((await setAccess('rob', person, 'view')).status).toBe(409)
    expect([state(id), (await named('Grace')).access]).toEqual(['draft', 'edit'])
    expect((await setAccess('ada', person, 'view')).status).toBe(200)
    expect(state(id)).toBe('canceled')
  })

  it('is accepted only while they may update the preprint', async () => {
    const { id } = (await startVersion('grace')).json
    await app.complete('grace', id, 'Version 2')
    const { json } = await app.call('grace', 'GET', `/api/submissions/${id}`)
    await authors('grace', id, json.authors)
    expect((await app.submit('grace', id)).status).toBe(200)
    const permit = (permission: string) =>
      app.sqlite
        .prepare(`UPDATE preprint_permissions SET permission = ? WHERE person_id = 'osf:gra'`)
        .run(permission)
    permit('read')
    expect((await app.accept(id)).status).toBe(409)
    expect(state(id)).toBe('pending')
    permit('write')
    expect((await app.accept(id)).status).toBe(200)
  })

  it('goes to the moderators only while they may update the preprint', async () => {
    const { id } = (await startVersion('grace')).json
    await app.complete('grace', id, 'Version 2')
    await authors('grace', id, [{ familyName: 'Grace', email: 'grace@account.org' }])
    app.sqlite.exec(
      `UPDATE preprint_permissions SET permission = 'read' WHERE person_id = 'osf:gra'`,
    )
    expect((await app.submit('grace', id)).status).toBe(403)
    app.sqlite.exec(
      `UPDATE preprint_permissions SET permission = 'write' WHERE person_id = 'osf:gra'`,
    )
    expect((await app.submit('grace', id)).status).toBe(200)
  })

  it('can be canceled by an admin of the preprint and by staff, not by other co-authors', async () => {
    const cancel = (user: string, id: string) =>
      app.call(user, 'POST', `/api/submissions/${id}/cancel`)
    const first = (await startVersion('grace')).json.id
    const mine = (await app.call('ada', 'GET', '/api/submissions')).json.preprints[0]
    expect([mine.openSubmissionMine, mine.openSubmissionBy]).toEqual([false, 'grace'])
    expect((await cancel('rob', first)).status).toBe(404)
    expect((await cancel('ada', first)).status).toBe(200)
    expect(state(first)).toBe('canceled')

    const second = (await startVersion('ada')).json.id
    expect((await cancel('grace', second)).status).toBe(404)
    const staff = await app.call('mod', 'GET', '/api/moderation/preprints/qup53')
    expect(staff.json.openVersion).toMatchObject({ id: second, startedBy: 'ada' })
    expect((await cancel('mod', second)).status).toBe(200)
    expect(state(second)).toBe('canceled')

    // A draft of a new preprint is its author's alone.
    const draft = (await app.call('ada', 'POST', '/api/submissions', {})).json.id
    expect((await cancel('mod', draft)).status).toBe(404)
  })
})
