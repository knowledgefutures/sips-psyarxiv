// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { ACCEPT_DOI_NOTE } from '~/shared/author-emails'

import { createTestD1 } from '../test/d1-sqlite'
import { decisionAddresses, MAX_COAUTHOR_RECEIPTS, receiptAddresses, render } from './notify'

describe('a decision email', () => {
  it('puts the message, the link, then the site’s note', () => {
    const html = render(
      { APP_URL: 'https://psyarxiv.org' },
      {
        subject: 'Accepted',
        body: 'Dear Ada,\n\nAccepted.',
        link: '/preprint/abc12',
        note: ACCEPT_DOI_NOTE,
        templateName: 'decision:accept',
      },
    )
    const order = ['Dear Ada', 'https://psyarxiv.org/preprint/abc12', 'registered with Crossref']
    const at = order.map((s) => html.indexOf(s))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})

let db: D1Database
let sqlite: DatabaseSync
let n = 0

/** Author rows, in order: [email, catalog person]. */
function authors(sub: string, rows: [string | null, string | null][]) {
  rows.forEach(([email, person], i) =>
    sqlite
      .prepare(
        `INSERT INTO submission_authors (id, submission_id, position, name, email, person_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(`a${++n}`, sub, i, `Author ${i}`, email, person),
  )
}

function mailed(sub: string, to: string, status = 'sent', template = 'sys-submission-received') {
  sqlite
    .prepare(
      `INSERT INTO email_log (id, to_address, from_address, subject, body, status, entity_type,
         entity_id, sent_at, template_name)
       VALUES (?, ?, 'f', 's', 'b', ?, 'submission', ?, '2026-12-03', ?)`,
    )
    .run(`m${++n}`, to, status, sub, template)
}

const receipt = (sub: string, action: 'submit' | 'resubmit' = 'submit', actor = 'ada@x.org') =>
  receiptAddresses(db, sub, action, actor)

/** Ada submits `s1`; Bea and Cy are her co-authors. */
beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  for (const u of ['ada', 'bea'])
    sqlite.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(u, `${u}@x.org`, u)
  sqlite.exec(`INSERT INTO submissions (id, submitter_id, state) VALUES ('s1', 'ada', 'pending')`)
  authors('s1', [
    ['ada@x.org', null],
    ['Bea@X.org ', null],
    ['cy@x.org', null],
  ])
})

describe('who gets a receipt', () => {
  it('on the first submit: the submitter and every author', async () => {
    expect(await receipt('s1')).toEqual({ to: ['ada@x.org', 'bea@x.org', 'cy@x.org'], held: [] })
  })

  it('on a resubmit after revisions: the submitter and whoever resubmitted', async () => {
    expect((await receipt('s1', 'resubmit')).to).toEqual(['ada@x.org'])
    expect((await receipt('s1', 'resubmit', 'bea@x.org')).to).toEqual(['bea@x.org', 'ada@x.org'])
  })

  it('submitted again after a retract: only those not yet sent one', async () => {
    mailed('s1', 'bea@x.org')
    mailed('s1', 'cy@x.org', 'skipped')
    expect((await receipt('s1')).to).toEqual(['ada@x.org', 'cy@x.org'])
  })

  it('Submit again after a rejection: only those added since', async () => {
    mailed('s1', 'bea@x.org')
    mailed('s1', 'cy@x.org')
    sqlite.exec(`
      INSERT INTO submissions (id, submitter_id, state)
        VALUES ('s2', 'ada', 'pending'), ('s3', 'ada', 'pending');
      INSERT INTO events (id, entity_type, entity_id, kind, data)
        VALUES ('e1', 'submission', 's2', 'created', '{"from":"s1"}'),
               ('e2', 'submission', 's3', 'created', '{"from":"s2"}');`)
    authors('s2', [
      ['ada@x.org', null],
      ['bea@x.org', null],
      ['dee@x.org', null],
    ])
    mailed('s2', 'dee@x.org')
    authors('s3', [
      ['ada@x.org', null],
      ['cy@x.org', null],
      ['dee@x.org', null],
      ['eve@x.org', null],
    ])
    expect((await receipt('s2')).to).toEqual(['ada@x.org'])
    expect((await receipt('s3')).to).toEqual(['ada@x.org', 'eve@x.org'])
  })

  it('a new version: only authors not already on the preprint', async () => {
    // From OSF: Bea and Cy are on its record, and no mail was ever sent about it.
    sqlite.exec(`
      INSERT INTO people (id, name) VALUES ('p-bea', 'Bea'), ('p-cy', 'Cy'), ('p-dee', 'Dee');
      INSERT INTO preprints (id, seq, title, source, submitter_id)
        VALUES ('pp001', 1, 'P', 'osf', 'osf:x');
      INSERT INTO preprint_authors (preprint_id, person_id, position)
        VALUES ('pp001', 'p-bea', 0), ('pp001', 'p-cy', 1);
      INSERT INTO submissions (id, submitter_id, state, preprint_id)
        VALUES ('v2', 'ada', 'pending', 'pp001');`)
    authors('v2', [
      ['ada@x.org', null],
      ['bea@x.org', 'p-bea'],
      ['cy@x.org', 'p-cy'],
      ['dee@x.org', 'p-dee'],
      ['eve@x.org', null],
    ])
    expect((await receipt('v2')).to).toEqual(['ada@x.org', 'dee@x.org', 'eve@x.org'])

    // That version was declined; the next one does not mail Eve again.
    mailed('v2', 'eve@x.org')
    sqlite.exec(`INSERT INTO submissions (id, submitter_id, state, preprint_id)
      VALUES ('v2b', 'ada', 'pending', 'pp001')`)
    authors('v2b', [
      ['ada@x.org', null],
      ['eve@x.org', null],
    ])
    expect((await receipt('v2b')).to).toEqual(['ada@x.org'])
  })

  it(`mails at most ${MAX_COAUTHOR_RECEIPTS} co-authors and holds the rest`, async () => {
    sqlite.exec(
      `INSERT INTO submissions (id, submitter_id, state) VALUES ('big', 'ada', 'pending')`,
    )
    authors(
      'big',
      Array.from({ length: 60 }, (_, i): [string, null] => [`c${i}@x.org`, null]),
    )
    const { to, held } = await receipt('big')
    expect(to).toHaveLength(MAX_COAUTHOR_RECEIPTS + 1)
    expect(to[0]).toBe('ada@x.org')
    expect(held).toEqual(Array.from({ length: 10 }, (_, i) => `c${i + 50}@x.org`))
  })

  it(`${MAX_COAUTHOR_RECEIPTS} over a submission's life: taking it back and submitting again mails no more`, async () => {
    sqlite.exec(
      `INSERT INTO submissions (id, submitter_id, state) VALUES ('big', 'ada', 'pending')`,
    )
    authors(
      'big',
      Array.from({ length: 60 }, (_, i): [string, null] => [`c${i}@x.org`, null]),
    )
    const first = await receipt('big')
    for (const a of first.to) mailed('big', a)
    for (const a of first.held) mailed('big', a, 'skipped')
    const again = await receipt('big')
    expect(again.to).toEqual(['ada@x.org'])
    expect(again.held).toHaveLength(10)

    // A co-author with edit access who already had one, submitting, frees no place.
    const byCoauthor = await receipt('big', 'submit', 'c0@x.org')
    expect(byCoauthor.to).toEqual(['c0@x.org', 'ada@x.org'])
    expect(byCoauthor.held).toHaveLength(10)
  })
})

describe('who gets a decision', () => {
  it('the submitter and the corresponding author', async () => {
    sqlite.exec(`UPDATE submission_authors SET corresponding = 1 WHERE email = 'cy@x.org'`)
    expect(await decisionAddresses(db, 's1')).toEqual(['ada@x.org', 'cy@x.org'])
  })

  it('with none marked, the first author', async () => {
    expect(await decisionAddresses(db, 's1')).toEqual(['ada@x.org'])
    sqlite.exec(`INSERT INTO submissions (id, submitter_id, state) VALUES ('s9', 'ada', 'pending')`)
    authors('s9', [
      ['bea@x.org', null],
      ['ada@x.org', null],
    ])
    expect(await decisionAddresses(db, 's9')).toEqual(['ada@x.org', 'bea@x.org'])
  })
})
