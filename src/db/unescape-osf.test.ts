// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createTestD1 } from '~/test/d1-sqlite'

import { unescapeHtml, unescapeOsf } from '../../tools/osf/model.mjs'

const MIGRATION = readFileSync(
  join(import.meta.dirname, 'migrations/0053_unescape_osf_text.sql'),
  'utf8',
)

/** Migration 0053 on a small catalog stored the way OSF sent it: HTML-escaped. */
function run() {
  const { sqlite } = createTestD1()
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, abstract, state, current_version, source, coi_statement,
      data_links, tags, first_author) VALUES
      ('ayd3t', 1, 'A rebuttal to DeLong, Urbach &amp; Kutas (2017)', 'Effects (|d| &lt; .30) &gt; 0, a &quot;gist&quot; &#39;view&#39;',
        'published', 1, 'osf', 'Mind &amp; Life Institute',
        '["https://researchbox.org/4708&amp;PEER_REVIEW_passcode=Y","https://x.org/?q=&quot;a&quot;"]',
        '["sensitivity &amp; specificity"]', 'DoBAt &amp; Ebikolwa Consortium'),
      ('lit01', 2, 'Writing &amp;lt; in HTML', 'Plain', 'published', 1, 'osf', NULL, '[]', '[]', NULL),
      ('cln02', 3, 'Clean & simple', 'p < .05', 'published', 1, 'native', NULL, '[]', '[]', NULL);
    INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, state, tags, data_links) VALUES
      ('ayd3t_v1', 'ayd3t', 1, 'A rebuttal to DeLong, Urbach &amp; Kutas (2017)', 'Effects (|d| &lt; .30)', 'published',
        '["sensitivity &amp; specificity"]', '["https://researchbox.org/4708&amp;PEER_REVIEW_passcode=Y"]');
    INSERT INTO people (id, name, affiliation, profile) VALUES
      ('osf:dob01', 'DoBAt &amp; Ebikolwa Consortium', 'Texas A&amp;M University',
        '{"social":{"scholar":"SRSfyf4AAAAJ&amp;hl=en"},"employment":[{"title":"Lecturer &quot;A&quot;"}]}');
    INSERT INTO version_authors (version_id, position, person_id, name, affiliation) VALUES
      ('ayd3t_v1', 0, 'osf:dob01', 'DoBAt &amp; Ebikolwa Consortium', 'Texas A&amp;M University');
    INSERT INTO preprint_authors (preprint_id, position, person_id) VALUES ('ayd3t', 0, 'osf:dob01');
    INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject) VALUES
      (1, 'A rebuttal to DeLong, Urbach &amp; Kutas (2017)', 'Effects (|d| &lt; .30)', 'DoBAt &amp; Ebikolwa Consortium', 'sensitivity &amp; specificity', ''),
      (3, 'Clean & simple', 'p < .05', '', '', '');
  `)
  for (const stmt of MIGRATION.split('--> statement-breakpoint')) if (stmt.trim()) sqlite.exec(stmt)
  const all = (sql: string) => sqlite.prepare(sql).all() as Record<string, unknown>[]
  return { all }
}

describe('migration 0053: OSF text stored HTML-escaped', () => {
  it('unescapes titles, abstracts, statements and names once', () => {
    const { all } = run()
    expect(
      all(`SELECT id, title, abstract, coi_statement, first_author FROM preprints ORDER BY seq`),
    ).toEqual([
      {
        id: 'ayd3t',
        title: 'A rebuttal to DeLong, Urbach & Kutas (2017)',
        abstract: `Effects (|d| < .30) > 0, a "gist" 'view'`,
        coi_statement: 'Mind & Life Institute',
        first_author: 'DoBAt & Ebikolwa Consortium',
      },
      // A writer's literal entity keeps one level of escaping: it means what they typed.
      {
        id: 'lit01',
        title: 'Writing &lt; in HTML',
        abstract: 'Plain',
        coi_statement: null,
        first_author: null,
      },
      {
        id: 'cln02',
        title: 'Clean & simple',
        abstract: 'p < .05',
        coi_statement: null,
        first_author: null,
      },
    ])
    expect(all(`SELECT title, abstract FROM preprint_versions`)).toEqual([
      { title: 'A rebuttal to DeLong, Urbach & Kutas (2017)', abstract: 'Effects (|d| < .30)' },
    ])
    expect(all(`SELECT name, affiliation FROM version_authors`)).toEqual([
      { name: 'DoBAt & Ebikolwa Consortium', affiliation: 'Texas A&M University' },
    ])
  })

  it('keeps JSON columns valid, with working links', () => {
    const { all } = run()
    const [p] = all(`SELECT data_links, tags FROM preprints WHERE id = 'ayd3t'`)
    expect(JSON.parse(p!.data_links as string)).toEqual([
      'https://researchbox.org/4708&PEER_REVIEW_passcode=Y',
      'https://x.org/?q="a"',
    ])
    expect(JSON.parse(p!.tags as string)).toEqual(['sensitivity & specificity'])
    const [v] = all(`SELECT data_links, tags FROM preprint_versions`)
    expect(JSON.parse(v!.tags as string)).toEqual(['sensitivity & specificity'])
    const [pe] = all(`SELECT name, affiliation, profile FROM people`)
    expect(pe).toMatchObject({
      name: 'DoBAt & Ebikolwa Consortium',
      affiliation: 'Texas A&M University',
    })
    expect(JSON.parse(pe!.profile as string)).toEqual({
      social: { scholar: 'SRSfyf4AAAAJ&hl=en' },
      employment: [{ title: 'Lecturer "A"' }],
    })
  })

  it('rewrites the search index rows whose text changed, and only those', () => {
    const { all } = run()
    expect(
      all(`SELECT rowid, title, abstract, author, tag FROM preprints_fts ORDER BY rowid`),
    ).toEqual([
      {
        rowid: 1,
        title: 'A rebuttal to DeLong, Urbach & Kutas (2017)',
        abstract: `Effects (|d| < .30) > 0, a "gist" 'view'`,
        author: 'DoBAt & Ebikolwa Consortium',
        tag: 'sensitivity & specificity',
      },
      { rowid: 2, title: 'Writing &lt; in HTML', abstract: 'Plain', author: '', tag: '' },
      { rowid: 3, title: 'Clean & simple', abstract: 'p < .05', author: '', tag: '' },
    ])
    expect(all(`SELECT name FROM sqlite_master WHERE name = 'unescape_fts'`)).toEqual([])
    // Cached lists and keyword counts are recomputed.
    expect(all(`SELECT key FROM catalog_aggregates`)).toEqual([{ key: 'changed' }])
  })
})

describe('unescapeOsf', () => {
  it('unescapes every string in an OSF response, once', () => {
    expect(
      unescapeOsf({
        attributes: {
          title: 'Urbach &amp; Kutas',
          description: 'p &lt; .001, &#39;a&#39; &#x2014; b &apos;c&apos;',
          tags: ['Garden &amp; Pyramid Model'],
          data_links: ['https://researchbox.org/4708&amp;PEER_REVIEW_passcode=Y'],
          version: 2,
          is_published: true,
          doi: null,
        },
      }),
    ).toEqual({
      attributes: {
        title: 'Urbach & Kutas',
        description: "p < .001, 'a' — b 'c'",
        tags: ['Garden & Pyramid Model'],
        data_links: ['https://researchbox.org/4708&PEER_REVIEW_passcode=Y'],
        version: 2,
        is_published: true,
        doi: null,
      },
    })
  })

  it('leaves plain text and unknown or invalid entities alone', () => {
    expect(unescapeHtml('A & B; C &Z; &#0; &#xD800; &amp;lt;')).toBe(
      'A & B; C &Z; &#0; &#xD800; &lt;',
    )
  })
})
