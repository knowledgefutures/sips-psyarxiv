# How it fits together

| Piece                                            | Where                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| Worker (Hono): API, auth, files, citation meta   | `src/worker/`                                                               |
| Catalog + workflow store                         | D1, the console's per environment (`src/db/schema.ts`)                      |
| Full-text search                                 | FTS5 table `preprints_fts` (`src/db/migrations/0001_fts.sql`)               |
| Manuscripts (uploads and OSF copies), bulk dumps | `kf/storage@1`, the console's bucket (`src/worker/storage.ts`)              |
| Sign-in                                          | KF console OIDC, client `sips_psyarxiv`                                     |
| Email                                            | Workers `send_email` from `notify.psyarxiv.org` (logged unless set to send) |
| Site                                             | React SPA in `src/`, served as static assets                                |
| Page counts on readers' pages                    | Gauge (`kf/gauge@1`), loaded by `src/lib/gauge.ts`                          |

The catalog came over from OSF, where PsyArXiv ran until 2026: every public version, its
contributors, subjects, files, and moderation history (`tools/osf/`, see
[osf-migration.md](osf-migration.md)).

## Each version's metadata

A version's metadata is its own and never changes once public; a change is a new version.
One exception: a verified ORCID iD an author links after publication is added to their entries
that have none, on every version, and the DOIs are sent again (`published-orcid.ts`, at
sign-in; 2026-12-16). Names, order and who is listed stay as accepted. Another, once: the
OSF-era versions take their authors as Crossref has them, by the rules in
`tools/single-flow/rules.ts` (Travis, 2026-12-17), so every DOI is sent from the site's own
records. Accept copies it from the submission onto the
`preprint_versions` row (title, abstract, license, keywords, language, and the COI, data,
preregistration and materials statements), `version_authors` (the authors as printed, with the
affiliations and ROR ids given for that version) and `version_subjects`. The submission stays
the moderation record, and alone holds the authors' emails and accounts. The version
page, the API's version records (`versions[].metadata`, `/api/v1/preprints/<id>/versions/<n>`),
the exports, the bulk files, the citation tags and the DOI records read it. The journal article,
the state, the first posted date, the supplements project and the base DOI are the work's. The
`preprints` row is a copy of the latest version's, written at Accept, for search, filters,
facets, lists and author pages, which all go by the latest version. A new version's form starts
from the version before it (`submissions/new-version.ts`).

OSF versions get theirs from the import (`tools/osf/build.mjs`): every public version's abstract,
contributors (each with the institution on their OSF profile when it was scraped: OSF has none
per paper), license, subjects, statements and keywords go to the same tables. A version imported
before that has no record of its own (`HAS_OWN_RECORD`, `catalog/own-record.ts`) and shows the
preprint's.

## Roles

`author` (anyone signed in) < `moderator` < `admin`. `BOOTSTRAP_ADMIN_EMAILS` promotes listed
addresses on sign-in, and `BOOTSTRAP_ADMIN_ACCOUNTS` the members of listed KF console accounts
(`kf` on staging); everyone else is added by an admin under **Staff → People** by email,
and the row is adopted the first time that person signs in.

## The public API

`/api/v1` — read-only, anonymous, CORS-open, documented at `/api` and described by
`/api/v1/openapi.json`. The site reads the catalog through the same endpoints. Search syntax:
`/help/search`. Exports: `format=ris|bibtex|csv|jsonl` (≤1,000 per request). Bulk: yearly
gzipped JSON Lines at `/api/v1/dumps`, rebuilt from **Staff → Bulk data**.
