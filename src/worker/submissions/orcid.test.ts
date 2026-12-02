// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { accountOrcids } from './orcid'

describe("authors' ORCID iDs come from their accounts (#199)", () => {
  it('gives only verified iDs', async () => {
    const { d1, sqlite } = createTestD1()
    const add = sqlite.prepare(
      'INSERT INTO users (id, email, name, orcid, orcid_verified) VALUES (?, ?, ?, ?, ?)',
    )
    add.run('ada', 'ada@x.org', 'Ada', '0000-0002-1825-0097', 1)
    add.run('bea', 'bea@x.org', 'Bea', '0000-0001-5109-3700', 0)
    add.run('cy', 'cy@x.org', 'Cy', null, 0)
    const got = await accountOrcids(d1, ['ada', 'bea', 'cy', 'ada'])
    expect([...got]).toEqual([['ada', '0000-0002-1825-0097']])
    expect((await accountOrcids(d1, [])).size).toBe(0)
  })
})
