/**
 * The "search in" selector: rewrite a plain query so every term is limited to one field,
 * using the field syntax the API reads (see src/worker/catalog/query.ts). Terms that already
 * name a field, and the operators, are left alone.
 */

export const SEARCH_IN = [
  { value: 'all', label: 'All fields' },
  { value: 'title', label: 'Title' },
  { value: 'abstract', label: 'Abstract' },
  { value: 'author', label: 'Author' },
  { value: 'tag', label: 'Keyword' },
] as const
export type SearchIn = (typeof SEARCH_IN)[number]['value']

const OPERATOR = /^(AND|OR|NOT)$/i
const HAS_FIELD = /^-?[a-zA-Z]+:/

export function scopeQuery(q: string, field: SearchIn): string {
  if (field === 'all' || !q.trim()) return q
  const tokens = q.match(/-?"[^"]*"\*?|[^\s]+/g) ?? []
  return tokens
    .map((tok) => {
      if (OPERATOR.test(tok) || HAS_FIELD.test(tok)) return tok
      // Keep parentheses outside the field prefix: "(anxiety" → "(title:anxiety".
      const m = /^(\(*)(-?)(.*?)(\)*)$/.exec(tok)
      if (!m) return tok
      const [, open, neg, body, close] = m
      if (!body || OPERATOR.test(body)) return tok
      return `${open}${neg}${field}:${body}${close}`
    })
    .join(' ')
}
