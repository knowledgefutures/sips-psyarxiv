/**
 * OpenAPI 3.1 description of `/api/v1`, served at `/api/v1/openapi.json` so a programmer can
 * generate a client, or load it into Swagger UI / Postman, without reading our docs page.
 * Kept by hand next to routes/v1.ts; a test checks the two list the same paths.
 */
import { BM25_WEIGHTS, SORTS, SUBJECT_FACET_MAX } from './search'

const str = { type: 'string' } as const
const strN = { type: ['string', 'null'] } as const
const int = { type: 'integer' } as const
const bool = { type: 'boolean' } as const

const searchParameters = [
  {
    name: 'q',
    in: 'query',
    description:
      'Search query. Words are ANDed. Supports "exact phrases", truncation (memor*, at least three letters), AND / OR / NOT, -exclusion, (grouping), and fields: title:, abstract:, author:, tag:, subject: (the abbreviations ti: ab: au: kw: su: also work). subject: matches the names from /subjects, so a quoted subject needs its full name. At most 500 characters, 32 terms and 8 truncated terms. A malformed query is refused with 400. See /help/search.',
    schema: str,
    example: 'title:"working memory" AND (child* OR adolescen*)',
  },
  {
    name: 'subject',
    in: 'query',
    description: 'Subject id(s), comma-separated or repeated. A parent includes its descendants.',
    schema: str,
  },
  { name: 'license', in: 'query', description: 'License id(s).', schema: str },
  { name: 'year_from', in: 'query', description: 'First-posted year, inclusive.', schema: int },
  { name: 'year_to', in: 'query', description: 'First-posted year, inclusive.', schema: int },
  { name: 'from', in: 'query', description: 'First posted on or after (YYYY-MM-DD).', schema: str },
  { name: 'to', in: 'query', description: 'First posted on or before (YYYY-MM-DD).', schema: str },
  {
    name: 'has_data',
    in: 'query',
    description: 'true: only preprints with open data links; false: only those without.',
    schema: bool,
  },
  {
    name: 'has_prereg',
    in: 'query',
    description: 'true: only preprints with preregistration links; false: only those without.',
    schema: bool,
  },
  {
    name: 'author',
    in: 'query',
    description: 'An author: an id from /authors (osf:ph9rr), an ORCID iD, or an OSF user id.',
    schema: str,
  },
  { name: 'language', in: 'query', description: 'ISO 639-1 code.', schema: str },
  {
    name: 'state',
    in: 'query',
    description:
      'published (default), withdrawn, or all. Withdrawn preprints are listed only when asked for.',
    schema: { type: 'string', enum: ['published', 'withdrawn', 'all'] },
  },
  {
    name: 'sort',
    in: 'query',
    description: `Default: relevance with a query (bm25, weighted title ${BM25_WEIGHTS[0]}, author ${BM25_WEIGHTS[2]}, tag ${BM25_WEIGHTS[3]}, abstract ${BM25_WEIGHTS[1]}, subject ${BM25_WEIGHTS[4]}), newest without.`,
    schema: { type: 'string', enum: [...SORTS] },
  },
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
  {
    name: 'per_page',
    in: 'query',
    description: 'Up to 100 for JSON; up to 1000 with format=.',
    schema: { type: 'integer', minimum: 1, maximum: 1000 },
  },
  {
    name: 'facets',
    in: 'query',
    description: `Include facet counts. For a search matching more than ${SUBJECT_FACET_MAX.toLocaleString('en-US')} preprints, subjects are not counted: \`facets.subjects\` is empty and \`facets.subjectsCounted\` is false.`,
    schema: bool,
  },
  {
    name: 'format',
    in: 'query',
    description: 'json (default), or an export: ris, bibtex, csv, or jsonl.',
    schema: { type: 'string', enum: ['json', 'ris', 'bibtex', 'csv', 'jsonl'] },
  },
]

const Author = {
  type: 'object',
  properties: {
    id: str,
    name: { ...str, description: 'As the site shows it.' },
    givenName: {
      ...strN,
      description: 'Given name(s) as the author gave them; null when only the full name is known.',
    },
    familyName: {
      ...strN,
      description: 'Family name as the author gave it; null when only the full name is known.',
    },
    orcid: strN,
  },
}

const PreprintSummary = {
  type: 'object',
  properties: {
    id: { ...str, description: 'Stable id; the OSF guid for preprints from OSF.' },
    title: {
      ...str,
      description: 'A withdrawn preprint\'s title starts "Withdrawn: ".',
    },
    abstract: strN,
    snippet: { ...strN, description: 'Abstract excerpt with <mark> highlights (with q only).' },
    state: {
      type: 'string',
      enum: ['published', 'withdrawn'],
      description:
        'withdrawn: the authors or PsyArXiv withdrew it. The record stays, with the public reason (withdrawalReason); see filesAvailable for whether its files do.',
    },
    version: int,
    doi: {
      ...strN,
      description: "The current version's DOI, once registered with Crossref (until then null).",
    },
    publicationDoi: { ...strN, description: 'DOI of the published journal article, if known.' },
    firstPostedAt: { ...strN, description: 'When version 1 went public (UTC).' },
    versionPostedAt: { ...strN, description: 'When the current version went public (UTC).' },
    license: { type: ['object', 'null'], properties: { id: str, name: str } },
    authors: { type: 'array', items: { $ref: '#/components/schemas/Author' } },
    authorCount: int,
    subjects: { type: 'array', items: { type: 'object', properties: { id: str, name: str } } },
    tags: { type: 'array', items: str },
    hasData: bool,
    hasPrereg: bool,
    language: str,
    url: str,
  },
}

export function openApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'PsyArXiv API',
      version: '1.0.0',
      description:
        'Read-only access to the PsyArXiv catalog. No key is required, and CORS is open. For the full catalog, use /dumps.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    paths: {
      '/preprints': {
        get: {
          summary: 'Search and list preprints',
          parameters: searchParameters,
          responses: {
            200: {
              description: 'A page of results, or an export file with format=.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      total: int,
                      page: int,
                      perPage: int,
                      interpreted: {
                        ...strN,
                        description: 'The query as the search engine read it.',
                      },
                      results: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/PreprintSummary' },
                      },
                      facets: { type: 'object' },
                      links: { type: 'object' },
                    },
                  },
                },
              },
            },
            400: { description: 'A malformed query, with an explanation in `error`.' },
          },
        },
      },
      '/preprints/{id}': {
        get: {
          summary: 'One preprint, with its versions',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: str },
            {
              name: 'format',
              in: 'query',
              schema: { type: 'string', enum: ['json', 'ris', 'bibtex', 'csv', 'jsonl'] },
            },
          ],
          responses: {
            200: {
              description:
                'The preprint: the summary fields, withdrawnAt and withdrawalReason, its versions, and filesAvailable.',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/PreprintSummary' },
                      {
                        type: 'object',
                        properties: {
                          withdrawnAt: strN,
                          withdrawalReason: {
                            ...strN,
                            description: 'The public reason given with a withdrawal.',
                          },
                          filesAvailable: {
                            ...bool,
                            description:
                              "False when the preprint was withdrawn with its files removed: the record keeps its metadata, and fileUrl, viewUrl, and each version's file links are null.",
                          },
                          fileUrl: strN,
                          versions: { type: 'array', items: { type: 'object' } },
                        },
                      },
                    ],
                  },
                },
              },
            },
            404: { description: 'Not found.' },
          },
        },
      },
      '/preprints/{id}/versions': {
        get: {
          summary: 'Version history, each with its own DOI and metadata',
          parameters: [{ name: 'id', in: 'path', required: true, schema: str }],
          responses: {
            200: {
              description:
                "Versions, newest first. `metadata` is the version's own authors, license, subjects, keywords, language, and statements; null for a version imported from OSF without a record of its own.",
            },
          },
        },
      },
      '/preprints/{id}/versions/{n}': {
        get: {
          summary: 'One version: the record as of that version',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: str },
            { name: 'n', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
            {
              name: 'format',
              in: 'query',
              schema: { type: 'string', enum: ['json', 'ris', 'bibtex', 'csv', 'jsonl'] },
            },
          ],
          responses: {
            200: { description: "The record, with that version's own metadata." },
            404: { description: 'No such preprint or version.' },
          },
        },
      },
      '/authors/{id}': {
        get: {
          summary: 'An author, with coauthors and subjects',
          parameters: [{ name: 'id', in: 'path', required: true, schema: str }],
          responses: { 200: { description: 'The author.' } },
        },
      },
      '/subjects': {
        get: {
          summary: 'The subject taxonomy with counts',
          responses: { 200: { description: 'Subjects.' } },
        },
      },
      '/licenses': {
        get: { summary: 'Licenses with counts', responses: { 200: { description: 'Licenses.' } } },
      },
      '/keywords': {
        get: {
          summary:
            'Keywords on published preprints, most used first, where a word starts with q (at least two characters)',
          parameters: [{ name: 'q', in: 'query', required: true, schema: str }],
          responses: { 200: { description: 'Up to 8 keywords with counts.' } },
        },
      },
      '/stats': {
        get: {
          summary: 'Catalog totals and time series',
          responses: {
            200: {
              description:
                'totals; monthly (new preprints a month); byYear (count, withPublicationDoi, revised, and the data and prereg statements as available, no, notApplicable, unanswered); subjectsByYear (the top two taxonomy levels, a count per year each); licensesByYear; licenses; topSubjects; usage (views and downloads).',
            },
          },
        },
      },
      '/dumps': {
        get: {
          summary: 'Bulk downloads: the catalog as gzipped JSON Lines, one file per year',
          responses: { 200: { description: 'Available files.' } },
        },
      },
      '/dumps/{name}': {
        get: {
          summary: 'Download one bulk file',
          parameters: [{ name: 'name', in: 'path', required: true, schema: str }],
          responses: { 200: { description: 'application/gzip' } },
        },
      },
    },
    components: { schemas: { Author, PreprintSummary } },
  }
}
