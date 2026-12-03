/**
 * The search syntax, translated to an FTS5 MATCH expression.
 *
 * What a reader can type, documented on /help/search and in the API docs:
 *
 *   working memory              both words, anywhere (AND is implied)
 *   "working memory"            the exact phrase
 *   memor*                      truncation: memory, memories, memorize…
 *   anxiety OR depression       either
 *   anxiety NOT depression      the first without the second (also: -depression)
 *   (anxiety OR worry) AND sleep
 *   title:priming               one field: title, abstract, author, tag, subject
 *   ti: ab: au: kw: su:         the same, as PsycINFO-style abbreviations
 *   title:"growth mindset"      a field with a phrase
 *   ti:(anxiety OR worry)       a field applied to a group
 *
 * Bare words are quoted before they reach FTS5, so punctuation in them ("self-report",
 * "COVID-19", "o'clock") is searched as text instead of read as syntax. Operators are matched
 * case-insensitively, so `and`/`or`/`not` work as well as the capitals.
 */

export const FIELDS = ['title', 'abstract', 'author', 'tag', 'subject'] as const
export type Field = (typeof FIELDS)[number]

const FIELD_ALIASES: Record<string, Field> = {
  title: 'title',
  ti: 'title',
  abstract: 'abstract',
  ab: 'abstract',
  author: 'author',
  authors: 'author',
  au: 'author',
  creator: 'author',
  tag: 'tag',
  tags: 'tag',
  kw: 'tag',
  keyword: 'tag',
  subject: 'subject',
  su: 'subject',
}

export class QuerySyntaxError extends Error {}

/**
 * Limits on what one search may ask. A search costs about as much as it matches, so a short
 * truncation (`s*`, five times `social`) is the most expensive thing anyone can type; three
 * letters (`con*`) cost about one common word.
 */
export const MAX_QUERY_LENGTH = 500
export const MAX_QUERY_TERMS = 32
export const MIN_PREFIX_LENGTH = 3
/**
 * Truncated terms in one search. Each reads every word in the index that starts with it, so a
 * query made of them costs many times a plain one, and each variation is a new cache entry.
 */
export const MAX_PREFIX_TERMS = 8

/**
 * The form a query is run and cached in: whitespace collapsed, lowercase. Nothing in the syntax
 * depends on case (the index folds it; operators and fields are read in any case), so
 * `Memory` and `memory` share one cached answer.
 */
export function normalizeQuery(q: string | undefined): string | undefined {
  const v = q?.replace(/\s+/g, ' ').trim().toLowerCase()
  return v || undefined
}

type Token =
  | { t: 'lparen'; field: Field | null }
  | { t: 'rparen' }
  | { t: 'op'; v: 'AND' | 'OR' | 'NOT' }
  | { t: 'term'; v: string; field: Field | null; phrase: boolean; prefix: boolean; negate: boolean }

function quote(s: string): string {
  return `"${s.replace(/"/g, '""')}"`
}

export function tokenize(input: string): Token[] {
  const out: Token[] = []
  let i = 0
  const s = input.replace(/[“”]/g, '"')
  while (i < s.length) {
    const ch = s[i]!
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '(') {
      out.push({ t: 'lparen', field: null })
      i++
      continue
    }
    if (ch === ')') {
      out.push({ t: 'rparen' })
      i++
      continue
    }

    let negate = false
    if (ch === '-' && i + 1 < s.length && !/\s/.test(s[i + 1]!)) {
      negate = true
      i++
    }

    // field: prefix
    let field: Field | null = null
    const fm = /^([a-zA-Z]+):/.exec(s.slice(i))
    if (fm && FIELD_ALIASES[fm[1]!.toLowerCase()]) {
      field = FIELD_ALIASES[fm[1]!.toLowerCase()]!
      i += fm[0].length
    }

    // ti:(anxiety OR worry) — the field applies to the whole group.
    if (field && s[i] === '(' && !negate) {
      out.push({ t: 'lparen', field })
      i++
      continue
    }

    if (s[i] === '"') {
      const end = s.indexOf('"', i + 1)
      const body = end === -1 ? s.slice(i + 1) : s.slice(i + 1, end)
      i = end === -1 ? s.length : end + 1
      let prefix = false
      if (s[i] === '*') {
        prefix = true
        i++
      }
      if (body.trim()) out.push({ t: 'term', v: body.trim(), field, phrase: true, prefix, negate })
      continue
    }

    let j = i
    while (j < s.length && !/[\s()"]/.test(s[j]!)) j++
    let word = s.slice(i, j)
    i = j
    if (!word) {
      if (field) throw new QuerySyntaxError(`Nothing to search for after "${field}:"`)
      continue
    }

    if (!field && !negate && /^(and|or|not)$/i.test(word)) {
      out.push({ t: 'op', v: word.toUpperCase() as 'AND' | 'OR' | 'NOT' })
      continue
    }

    let prefix = false
    if (word.endsWith('*')) {
      prefix = true
      word = word.replace(/\*+$/, '')
    }
    if (!word) continue
    out.push({ t: 'term', v: word, field, phrase: false, prefix, negate })
  }
  return out
}

function termExpr(tok: Extract<Token, { t: 'term' }>): string {
  // FTS5 prefix queries apply to the last token of a quoted string: "memor"* works.
  const body = quote(tok.v) + (tok.prefix ? '*' : '')
  return tok.field ? `${tok.field} : ${body}` : body
}

/**
 * Build the MATCH expression. Implicit AND between adjacent terms; `-term` becomes `NOT term`,
 * which FTS5 only allows as a binary operator, so a leading negation is an error with a
 * readable message rather than an FTS5 one.
 */
export function toFts(input: string): string | null {
  if (input.length > MAX_QUERY_LENGTH) {
    throw new QuerySyntaxError(`A search can be at most ${MAX_QUERY_LENGTH} characters long`)
  }
  const tokens = tokenize(input)
  const terms = tokens.filter((t) => t.t === 'term')
  if (terms.length > MAX_QUERY_TERMS) {
    throw new QuerySyntaxError(`A search can have at most ${MAX_QUERY_TERMS} terms`)
  }
  if (terms.filter((t) => t.prefix).length > MAX_PREFIX_TERMS) {
    throw new QuerySyntaxError(
      `A search can have at most ${MAX_PREFIX_TERMS} truncated terms (those ending in *)`,
    )
  }
  for (const t of terms) {
    // The prefix applies to the last word of a phrase: "working mem"*.
    const last =
      t.v
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .pop() ?? ''
    if (t.prefix && [...last].length < MIN_PREFIX_LENGTH) {
      throw new QuerySyntaxError(
        `Truncation needs at least ${MIN_PREFIX_LENGTH} letters before the *, e.g. "mem*"`,
      )
    }
  }
  if (!tokens.some((t) => t.t === 'term')) {
    // A lone operator reads as nothing typed yet; an opened group is a query left unfinished.
    const open = tokens.find((t) => t.t === 'lparen')
    if (open) throw new QuerySyntaxError(emptyGroup(open.field))
    return null
  }

  const parts: string[] = []
  let depth = 0
  let prev: Token | null = null
  const needsOperand = () => prev == null || prev.t === 'op' || prev.t === 'lparen'

  for (const tok of tokens) {
    if (tok.t === 'term') {
      if (tok.negate) {
        if (needsOperand()) {
          throw new QuerySyntaxError(
            `"-${tok.v}" needs something before it to exclude from, e.g. "anxiety -depression"`,
          )
        }
        parts.push('NOT', termExpr(tok))
      } else {
        if (!needsOperand()) parts.push('AND')
        parts.push(termExpr(tok))
      }
    } else if (tok.t === 'op') {
      if (needsOperand()) throw new QuerySyntaxError(`"${tok.v}" needs a term before it`)
      parts.push(tok.v)
    } else if (tok.t === 'lparen') {
      if (!needsOperand()) parts.push('AND')
      parts.push(tok.field ? `${tok.field} : (` : '(')
      depth++
    } else {
      if (depth === 0) throw new QuerySyntaxError('A closing parenthesis has no opening one')
      if (prev?.t === 'op' || prev?.t === 'lparen') {
        throw new QuerySyntaxError('Something is missing before ")"')
      }
      parts.push(')')
      depth--
    }
    prev = tok
  }
  if (prev?.t === 'op') throw new QuerySyntaxError(`"${prev.v}" needs a term after it`)
  if (prev?.t === 'lparen') throw new QuerySyntaxError(emptyGroup(prev.field))
  while (depth-- > 0) parts.push(')')
  return parts.join(' ')
}

function emptyGroup(field: Field | null): string {
  return `Nothing to search for after "${field ? `${field}:(` : '('}"`
}
