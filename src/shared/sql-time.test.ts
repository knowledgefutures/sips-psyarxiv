import { describe, expect, it } from 'vitest'

import { daysSince, msSince, parseSqlTime, sqlNow } from './sql-time'

describe('sql-time', () => {
  it('writes and reads SQLite form as UTC', () => {
    const d = new Date('2026-12-03T05:27:07.900Z')
    expect(sqlNow(d)).toBe('2026-12-03 05:27:07')
    expect(parseSqlTime('2026-12-03 05:27:07').toISOString()).toBe('2026-12-03T05:27:07.000Z')
  })

  it('reads an ISO string as written', () => {
    expect(parseSqlTime('2026-12-03T05:27:07Z').toISOString()).toBe('2026-12-03T05:27:07.000Z')
  })

  it('measures from a stored time', () => {
    const now = Date.parse('2026-12-04T05:27:07Z')
    expect(msSince('2026-12-04 05:27:06', now)).toBe(1000)
    expect(daysSince('2026-12-03 05:27:07', now)).toBe(1)
  })
})
