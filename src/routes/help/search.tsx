/**
 * Search syntax reference, with systematic-review examples (crum Q11, Q12, Q8). Mirrors the
 * grammar in src/worker/catalog/query.ts and the ranking weights in catalog/search.ts.
 */
import { Link } from 'react-router'

import { Page, PageHeader } from '~/components/ui'

const SYNTAX: [string, string][] = [
  ['working memory', 'Both words, anywhere in the record. AND is implied between terms.'],
  ['"working memory"', 'The exact phrase.'],
  ['memor*', 'Truncation: memory, memories, memorize, memorial… There is no automatic stemming.'],
  ['anxiety OR worry', 'Either term.'],
  ['anxiety NOT depression', 'The first without the second. "anxiety -depression" means the same.'],
  ['(anxiety OR worry) AND sleep', 'Group with parentheses.'],
  [
    'title:priming',
    'Limit a term to one field: title, abstract, author, tag (keywords), or subject.',
  ],
  ['title:"growth mindset"', 'A field with a phrase.'],
  [
    'author:vazire',
    'Matches a whole name in the author list, given or family. For the start of a name, add *: author:vaz*.',
  ],
  ['ti:  ab:  au:  kw:  su:', 'The PsycINFO abbreviations of the same fields also work.'],
]

const EXAMPLES: [string, string][] = [
  [
    'Replications of priming or ego-depletion effects',
    'title:replicat* AND (priming OR "ego depletion")',
  ],
  [
    'Registered reports on mindfulness, excluding protocols',
    'mindful* AND "registered report" NOT title:protocol',
  ],
  [
    'Children and working memory, in the title only',
    'title:"working memory" AND title:(child* OR adolescen*)',
  ],
  ['Works by one author, searched by surname', 'author:Lakens'],
  ['Papers with open-science keywords', 'tag:"open science" OR tag:reproducibility'],
]

export default function SearchHelp() {
  return (
    <Page width="reading">
      <PageHeader
        eyebrow="Help"
        title="Search syntax"
        subtitle="The search box and the API's q parameter use the same syntax, which supports precise and reproducible searches."
      />

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Search syntax</caption>
          <thead className="border-line bg-paper text-muted border-b text-xs">
            <tr>
              <th scope="col" className="px-4 py-2">
                Type
              </th>
              <th scope="col" className="px-4 py-2">
                Finds
              </th>
            </tr>
          </thead>
          <tbody>
            {SYNTAX.map(([q, d]) => (
              <tr key={q} className="border-line border-b align-top last:border-0">
                <td className="px-4 py-2.5 font-mono text-xs whitespace-nowrap">
                  <Link
                    to={`/search?q=${encodeURIComponent(q.split('  ')[0]!)}`}
                    className="text-brand-700 hover:underline"
                  >
                    {q}
                  </Link>
                </td>
                <td className="text-ink-soft px-4 py-2.5">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="prose-body mt-8">
        <h2>Examples for systematic reviews</h2>
      </div>
      <ul className="card divide-line divide-y">
        {EXAMPLES.map(([label, q]) => (
          <li
            key={q}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="text-ink-soft text-sm">{label}</span>
            <Link
              to={`/search?q=${encodeURIComponent(q)}`}
              className="text-brand-700 font-mono text-xs hover:underline"
            >
              {q}
            </Link>
          </li>
        ))}
      </ul>

      <div className="prose-body mt-8">
        <h2>How it reads your query</h2>
        <ul>
          <li>
            Operators work in capitals or lower case: <code>and</code>, <code>or</code>,{' '}
            <code>not</code>.
          </li>
          <li>
            Punctuation inside a word is searched as text, so <code>self-report</code> and{' '}
            <code>COVID-19</code> work without quotes.
          </li>
          <li>
            Accents are ignored: <code>Muller</code> finds Müller.
          </li>
          <li>
            <code>subject:</code> searches subject names as listed under{' '}
            <Link to="/subjects">Subjects</Link>. A quoted name matches those words in order, so{' '}
            <code>subject:"Social and Personality Psychology"</code> finds it and{' '}
            <code>subject:"Social Psychology"</code> does not. To include a subject's subfields, use
            the Subject filter (the API's <code>subject</code> parameter).
          </li>
          <li>
            A query that cannot be read, such as one that starts with <code>NOT</code>, ends with{' '}
            <code>AND</code>, or leaves a bracket empty, is refused with an explanation rather than
            guessed at.
          </li>
          <li>
            Under the results, <em>Searched as</em> shows exactly what was run, so a search can be
            reported in a methods section and repeated.
          </li>
        </ul>

        <h2>How results are ranked</h2>
        <p>
          With a query, results are sorted by relevance using BM25, the standard ranking for
          full-text search. A match counts for more in some fields than others: title 10, author 6,
          keywords 5, abstract 4, subject 2. Without a query, the newest versions come first.
          Results can also be sorted by date or title, which is usually preferable for a
          reproducible review.
        </p>

        <h2>Dates</h2>
        <p>
          Each preprint has two dates. <strong>First posted</strong> is when version 1 went public;
          it never changes. <strong>Version</strong> is when the current version went public. Year
          filters and the year counts use first posted, so a 2024 paper revised in 2026 is still
          counted in 2024.
        </p>

        <h2>Exporting results</h2>
        <p>
          The Export menu on the results page downloads the current search as RIS (EndNote, Zotero,
          Covidence, Rayyan), BibTeX, CSV, or JSON Lines, up to 1,000 records at a time, and can
          copy the equivalent API address. For larger sets use the <Link to="/api">API</Link> or the{' '}
          <Link to="/api#bulk">bulk files</Link>.
        </p>
      </div>
    </Page>
  )
}
