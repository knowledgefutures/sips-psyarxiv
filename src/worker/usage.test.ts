import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import { CATALOG_STAMP_SQL } from './cache'
import {
  countsAsFetch,
  fromOwnPage,
  isBot,
  mergeMetrics,
  PER_SOURCE_CAP,
  recountUsageDays,
  rollUpUsage,
  sourceAddress,
  splitOsfVersionId,
  underWriteLimit,
  USAGE_CURSOR,
  usageStats,
  visitorId,
} from './usage'

describe('fromOwnPage', () => {
  const url = 'https://psyarxiv.org/api/usage'
  it("accepts this site's pages and refuses others", () => {
    expect(fromOwnPage('https://psyarxiv.org', 'same-origin', url)).toBe(true)
    expect(fromOwnPage('https://psyarxiv.org', undefined, url)).toBe(true)
    expect(fromOwnPage('https://elsewhere.example', 'cross-site', url)).toBe(false)
    expect(fromOwnPage('https://psyarxiv.org', 'cross-site', url)).toBe(false)
    expect(fromOwnPage(undefined, undefined, url)).toBe(false)
    expect(fromOwnPage('null', undefined, url)).toBe(false)
  })
})

describe('underWriteLimit', () => {
  it('drops writes past the limit within a minute, and starts again the next', () => {
    const t = 1_800_000_000_000
    const results = Array.from({ length: 40 }, () => underWriteLimit('flood', t))
    expect(results.filter(Boolean)).toHaveLength(30)
    expect(underWriteLimit('flood', t + 60_000)).toBe(true)
    expect(underWriteLimit('someone-else', t)).toBe(true)
  })
})

describe('isBot', () => {
  it('passes browsers and flags crawlers, scripts and empty agents', () => {
    expect(
      isBot(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      ),
    ).toBe(false)
    expect(
      isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0'),
    ).toBe(false)
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(
      true,
    )
    expect(isBot('python-requests/2.32')).toBe(true)
    expect(isBot('curl/8.7.1')).toBe(true)
    expect(isBot('')).toBe(true)
    expect(isBot(undefined)).toBe(true)
  })
})

describe('countsAsFetch', () => {
  it('counts a whole file or a range from the start, once', () => {
    expect(countsAsFetch('GET', undefined)).toBe(true)
    expect(countsAsFetch('GET', 'bytes=0-')).toBe(true)
    expect(countsAsFetch('GET', 'bytes=0-65535')).toBe(true)
    expect(countsAsFetch('GET', 'bytes=65536-131071')).toBe(false)
    expect(countsAsFetch('HEAD', undefined)).toBe(false)
  })
})

describe('visitorId', () => {
  it('is stable within a day and changes the next', async () => {
    const a = await visitorId('s', '2026-11-11', '1.2.3.4', 'ua')
    expect(await visitorId('s', '2026-11-11', '1.2.3.4', 'ua')).toBe(a)
    expect(await visitorId('s', '2026-11-12', '1.2.3.4', 'ua')).not.toBe(a)
    expect(a).not.toContain('1.2.3.4')
  })

  it('counts an IPv6 /64, which one customer holds whole, as one address', async () => {
    expect(sourceAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2')
    expect(sourceAddress('1.2.3.4')).toBe('1.2.3.4')
    const a = await visitorId('s', '2026-11-11', '2001:db8:1:2::1', '')
    expect(await visitorId('s', '2026-11-11', '2001:db8:1:2:ffff::9', '')).toBe(a)
    expect(await visitorId('s', '2026-11-11', '2001:db8:1:3::1', '')).not.toBe(a)
  })
})

describe('splitOsfVersionId', () => {
  it('splits OSF version ids', () => {
    expect(splitOsfVersionId('sd5z7_v3')).toEqual({ preprintId: 'sd5z7', version: 3 })
    expect(splitOsfVersionId('sd5z7')).toBeNull()
  })
})

describe('mergeMetrics', () => {
  it("adds this site's counts to OSF's, per version and for the work", () => {
    const { total, byVersion } = mergeMetrics(
      [
        { version: 1, views: 104, downloads: 202, captured_at: '2026-11-11T20:00:00Z' },
        { version: 3, views: 70, downloads: 283, captured_at: '2026-11-11T21:00:00Z' },
      ],
      [
        { version: 3, kind: 'view', n: 5 },
        { version: 3, kind: 'download', n: 2 },
        { version: 3, kind: 'read', n: 1 },
        { version: 4, kind: 'view', n: 1 },
      ],
    )
    expect(byVersion.get(1)).toMatchObject({ views: 104, downloads: 202 })
    expect(byVersion.get(3)).toMatchObject({
      views: 75,
      downloads: 286,
      osf: { views: 70, downloads: 283 },
      site: { views: 5, downloads: 2, reads: 1 },
    })
    expect(byVersion.get(4)).toMatchObject({ views: 1, downloads: 0, osf: null })
    expect(total).toMatchObject({
      views: 180,
      downloads: 488,
      osf: { views: 174, downloads: 485, capturedAt: '2026-11-11T21:00:00Z' },
      site: { views: 6, downloads: 2, reads: 1 },
    })
  })

  it('has no OSF part when OSF has no counts', () => {
    expect(mergeMetrics([], []).total).toEqual({
      views: 0,
      downloads: 0,
      osf: null,
      site: { views: 0, downloads: 0, reads: 0 },
    })
  })
})

type Sqlite = ReturnType<typeof createTestD1>['sqlite']

function catalogVersion(sqlite: Sqlite) {
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, state) VALUES ('abcde', 1, 'A preprint', 'published');
    INSERT INTO preprint_versions (id, preprint_id, version, title) VALUES ('v1', 'abcde', 1, 'A');
  `)
}

const DAY_MS = 86_400_000
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const stamp = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19)

/** `usage_daily`, in a fixed order. */
function daily(sqlite: Sqlite) {
  return sqlite
    .prepare(
      `SELECT preprint_id, version, kind, day, total, uniq FROM usage_daily
       ORDER BY preprint_id, version, kind, day`,
    )
    .all()
}

/** From here on, counts the rows inserted into or updated in `usage_daily`. */
function countWrites(sqlite: Sqlite): () => number {
  sqlite.exec(`
    CREATE TABLE daily_writes (n INTEGER);
    CREATE TRIGGER daily_insert AFTER INSERT ON usage_daily
      BEGIN INSERT INTO daily_writes VALUES (1); END;
    CREATE TRIGGER daily_update AFTER UPDATE ON usage_daily
      BEGIN INSERT INTO daily_writes VALUES (1); END;
  `)
  return () => (sqlite.prepare('SELECT count(*) AS n FROM daily_writes').get() as { n: number }).n
}

describe('rollUpUsage', () => {
  it('counts repeats within 30 seconds once, skips bots, and is idempotent', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
       VALUES (?, ?, 'abcde', 1, ?, ?, ?, 0)`,
    )
    const day = '2026-11-11'
    insert.run(`${day} 10:00:01`, day, 'view', 'a', 0)
    insert.run(`${day} 10:00:05`, day, 'view', 'a', 0) // same 30 s: once
    insert.run(`${day} 10:05:00`, day, 'view', 'a', 0) // later: again
    insert.run(`${day} 10:00:02`, day, 'view', 'b', 0)
    insert.run(`${day} 10:00:03`, day, 'view', 'bot', 1) // not counted
    insert.run(`${day} 10:01:00`, day, 'download', 'a', 0)
    await rollUpUsage(d1, day)
    await rollUpUsage(d1, day) // idempotent
    const rows = sqlite
      .prepare('SELECT kind, total, uniq FROM usage_daily ORDER BY kind')
      .all() as { kind: string; total: number; uniq: number }[]
    expect(rows).toEqual([
      { kind: 'download', total: 1, uniq: 1 },
      { kind: 'view', total: 3, uniq: 2 },
    ])
  })

  it('caps what one address adds, whatever user agents it sends', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, source, bot, staff)
       VALUES (?, ?, 'abcde', 1, 'view', ?, ?, 0, 0)`,
    )
    const day = '2026-11-11'
    // One machine, a new user agent each time: PER_SOURCE_CAP at most.
    for (let i = 0; i < 100; i++) insert.run(`${day} 10:00:00`, day, `ua${i}`, 'one-ip')
    // Two readers elsewhere.
    insert.run(`${day} 10:00:00`, day, 'r1', 'ip-2')
    insert.run(`${day} 10:00:00`, day, 'r2', 'ip-3')
    await rollUpUsage(d1, day)
    const row = sqlite.prepare('SELECT total, uniq FROM usage_daily').get()
    expect(row).toEqual({ total: PER_SOURCE_CAP + 2, uniq: PER_SOURCE_CAP + 2 })
  })

  it('counts nothing for a version the catalog lacks', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    sqlite.exec(`
      INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
      VALUES ('2026-11-11 10:00:00', '2026-11-11', 'zzzzz', 1, 'view', 'a', 0, 0),
             ('2026-11-11 10:00:00', '2026-11-11', 'abcde', 9, 'view', 'a', 0, 0);
    `)
    await rollUpUsage(d1, '2026-11-11')
    expect(sqlite.prepare('SELECT count(*) AS n FROM usage_daily').get()).toEqual({ n: 0 })
  })

  it('equals a full recount after every run, over events spread across midnight', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state)
        VALUES ('abcde', 1, 'A', 'published'), ('fghij', 2, 'B', 'published');
      INSERT INTO preprint_versions (id, preprint_id, version, title)
        VALUES ('v1', 'abcde', 1, 'A'), ('v2', 'abcde', 2, 'A'), ('v3', 'fghij', 1, 'B');
    `)
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, source, bot, staff)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    )
    const add = (
      ms: number,
      [id, version]: [string, number],
      kind: string,
      visitor: string,
      source: string | null,
      bot = 0,
    ) => {
      const at = stamp(ms)
      insert.run(at, at.slice(0, 10), id, version, kind, visitor, source, bot)
    }
    // The last one is not in the catalog.
    const targets: [string, number][] = [
      ['abcde', 1],
      ['abcde', 2],
      ['fghij', 1],
      ['zzzzz', 1],
    ]
    const kinds = ['view', 'read', 'download']
    let seed = 7
    const rand = (n: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % n
    }
    const day1 = isoDay(Date.now() - DAY_MS)
    const day2 = isoDay(Date.now())
    const base = Date.parse(`${day1}T23:30:00Z`)
    // Six ten-minute runs, three before midnight and three after.
    for (let run = 0; run < 6; run++) {
      const start = base + run * 600_000
      for (let i = 0; i < 40; i++) {
        add(
          start + rand(600) * 1000,
          targets[rand(4)]!,
          kinds[rand(3)]!,
          `v${rand(6)}`,
          rand(4) ? `s${rand(3)}` : null,
          rand(10) ? 0 : 1,
        )
      }
      // One address, many user agents: past the cap on each day.
      for (let i = 0; i < 8; i++)
        add(start + i * 1000, targets[0]!, 'view', `f${run}-${i}`, 'flood')
      // A repeat within 30 seconds of one counted in the run before.
      if (run === 1) add(Date.parse(`${day1}T23:49:31Z`), targets[0]!, 'view', 'x', 's0')
      if (run === 2) add(Date.parse(`${day1}T23:49:45Z`), targets[0]!, 'view', 'x', 's0')
      // Written after midnight, from requests before it.
      if (run === 3) {
        for (let i = 0; i < 3; i++)
          add(base + 1_790_000 + i * 1000, targets[i]!, 'view', `late${i}`, 's1')
      }
      await rollUpUsage(d1, day1)
      const rolled = daily(sqlite)
      await recountUsageDays(d1, [day1, day2])
      expect(rolled).toEqual(daily(sqlite))
    }
    const days = new Set(daily(sqlite).map((r) => r['day']))
    expect([...days].sort()).toEqual([day1, day2])
    const flooded = sqlite
      .prepare(
        `SELECT total FROM usage_daily
         WHERE preprint_id = 'abcde' AND version = 1 AND kind = 'view' AND day = ?`,
      )
      .get(day1) as { total: number }
    expect(flooded.total).toBeGreaterThanOrEqual(PER_SOURCE_CAP)
  })

  it('writes only the rows whose counts changed, and moves its cursor', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state)
        VALUES ('abcde', 1, 'A', 'published'), ('fghij', 2, 'B', 'published');
      INSERT INTO preprint_versions (id, preprint_id, version, title)
        VALUES ('v1', 'abcde', 1, 'A'), ('v2', 'fghij', 1, 'B');
    `)
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
       VALUES (?, ?, ?, 1, 'view', ?, 0, 0)`,
    )
    const day = isoDay(Date.now())
    insert.run(`${day} 10:00:00`, day, 'abcde', 'a')
    insert.run(`${day} 10:00:00`, day, 'fghij', 'a')
    await rollUpUsage(d1, day)
    const writes = countWrites(sqlite)
    const cursor = () =>
      sqlite.prepare('SELECT value FROM catalog_aggregates WHERE key = ?').get(USAGE_CURSOR)
    const lastId = () => sqlite.prepare('SELECT max(id) AS id FROM usage_events').get()!['id']
    expect(cursor()).toEqual({ value: String(lastId()) })

    // Nothing new: nothing written.
    await rollUpUsage(d1, day)
    expect(writes()).toBe(0)
    // A repeat within 30 seconds: counted again, the same, so not written.
    insert.run(`${day} 10:00:10`, day, 'abcde', 'a')
    await rollUpUsage(d1, day)
    expect(writes()).toBe(0)
    expect(cursor()).toEqual({ value: String(lastId()) })
    // A new reader of one: that row alone.
    insert.run(`${day} 10:05:00`, day, 'fghij', 'b')
    await rollUpUsage(d1, day)
    expect(writes()).toBe(1)
    expect(daily(sqlite)).toEqual([
      { preprint_id: 'abcde', version: 1, kind: 'view', day, total: 1, uniq: 1 },
      { preprint_id: 'fghij', version: 1, kind: 'view', day, total: 2, uniq: 2 },
    ])
  })

  it('moves its cursor without moving the catalog stamp', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    sqlite.exec(
      `INSERT OR REPLACE INTO catalog_aggregates (key, value, computed_at)
         VALUES ('changed', 'null', '2026-01-01 00:00:00')`,
    )
    const day = isoDay(Date.now())
    sqlite
      .prepare(
        `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
         VALUES (?, ?, 'abcde', 1, 'view', 'a', 0, 0)`,
      )
      .run(`${day} 10:00:00`, day)
    await rollUpUsage(d1, day)
    expect(
      sqlite.prepare('SELECT key FROM catalog_aggregates WHERE key = ?').get(USAGE_CURSOR),
    ).toBeTruthy()
    expect(sqlite.prepare(CATALOG_STAMP_SQL).get()).toEqual({ at: '2026-01-01 00:00:00' })
  })

  it('counts an event for yesterday written after midnight on yesterday', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
       VALUES (?, ?, 'abcde', 1, 'view', ?, 0, 0)`,
    )
    const day1 = isoDay(Date.now() - DAY_MS)
    const day2 = isoDay(Date.now())
    insert.run(`${day1} 23:55:00`, day1, 'a')
    await rollUpUsage(d1, day1)
    const writes = countWrites(sqlite)
    insert.run(`${day1} 23:59:59`, day1, 'b')
    insert.run(`${day2} 00:00:05`, day2, 'c')
    await rollUpUsage(d1, day2)
    expect(writes()).toBe(2)
    expect(daily(sqlite)).toEqual([
      { preprint_id: 'abcde', version: 1, kind: 'view', day: day1, total: 2, uniq: 2 },
      { preprint_id: 'abcde', version: 1, kind: 'view', day: day2, total: 1, uniq: 1 },
    ])
  })

  it('drops a version taken out of the catalog from the days it counts again', async () => {
    const { d1, sqlite } = createTestD1()
    catalogVersion(sqlite)
    sqlite.exec(
      `INSERT INTO preprint_versions (id, preprint_id, version, title) VALUES ('v2', 'abcde', 2, 'A')`,
    )
    const insert = sqlite.prepare(
      `INSERT INTO usage_events (at, day, preprint_id, version, kind, visitor, bot, staff)
       VALUES (?, ?, 'abcde', ?, 'view', ?, 0, 0)`,
    )
    const day = isoDay(Date.now())
    insert.run(`${day} 10:00:00`, day, 1, 'a')
    insert.run(`${day} 10:00:00`, day, 2, 'a')
    await rollUpUsage(d1, day)
    expect(daily(sqlite)).toHaveLength(2)
    sqlite.exec(`DELETE FROM preprint_versions WHERE id = 'v2'`)
    insert.run(`${day} 10:05:00`, day, 1, 'b')
    await rollUpUsage(d1, day)
    const rolled = daily(sqlite)
    expect(rolled).toEqual([
      { preprint_id: 'abcde', version: 1, kind: 'view', day, total: 2, uniq: 2 },
    ])
    await recountUsageDays(d1, [day])
    expect(daily(sqlite)).toEqual(rolled)
  })

  it('feeds the stats with OSF and site counts together', async () => {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO preprints (id, seq, title, state) VALUES ('abcde', 1, 'A preprint', 'published');
      INSERT INTO preprint_versions (id, preprint_id, version, title, osf_id)
        VALUES ('v1', 'abcde', 1, 'A preprint', 'abcde_v1');
      INSERT INTO osf_metrics VALUES ('abcde_v1', 'abcde', 1, 10, 20, '2026-11-11T20:00:00Z');
      -- A rejected version on OSF: not in the catalog, not counted.
      INSERT INTO osf_metrics VALUES ('abcde_v2', 'abcde', 2, 500, 500, '2026-11-11T20:00:00Z');
      INSERT INTO usage_daily VALUES ('abcde', 1, 'view', '2026-11-11', 3, 2);
      INSERT INTO usage_daily VALUES ('abcde', 1, 'read', '2026-11-11', 1, 1);
    `)
    const s = await usageStats(d1)
    expect(s.views).toBe(13)
    expect(s.downloads).toBe(21)
    expect(s.osf).toMatchObject({ versions: 1, views: 10, importedVersions: 1, countedVersions: 1 })
    expect(s.mostDownloaded).toEqual([
      { id: 'abcde', title: 'A preprint', firstPostedAt: null, views: 13, downloads: 21 },
    ])
  })
})
