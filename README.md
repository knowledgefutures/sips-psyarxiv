# PsyArXiv

The new platform for [PsyArXiv](https://psyarxiv.com), the preprint server run by the Society
for the Improvement of Psychological Science (SIPS), built by Knowledge Futures. One
Cloudflare Worker serves the public catalog, search, the public API, submission, moderation
and withdrawal.

- **Prototype:** https://next.psyarxiv.org (not indexed; PsyArXiv's live home is still OSF)
- **Later:** https://www.psyarxiv.org at cutover
- Plan and status: `_meta/planning/sips/psyarxiv/_open.md`

## How it fits together

| Piece                                            | Where                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Worker (Hono): API, auth, files, citation meta   | `src/worker/`                                                                  |
| Catalog + workflow store                         | D1 `sips-psyarxiv` (`src/db/schema.ts`)                                        |
| Full-text search                                 | FTS5 table `preprints_fts` (`src/db/migrations/0001_fts.sql`)                  |
| Manuscripts (uploads and OSF copies), bulk dumps | R2 `sips-psyarxiv-files`                                                       |
| Sign-in                                          | KF console OIDC, client `sips_psyarxiv`                                        |
| Email                                            | Workers `send_email` from `notify.knowledgefutures.org` (logged only, for now) |
| Site                                             | React SPA in `src/`, served as static assets                                   |

The catalog is seeded from the OSF snapshot the demo used (`tools/import/`): 53,074 preprints
(accepted and withdrawn; latest version of each), 83,679 contributors, the subject taxonomy.
The full OSF scrape (every version, account ages, private moderation data once we have the
role) replaces it before launch.

### Roles

`author` (anyone signed in) < `moderator` < `admin`. `BOOTSTRAP_ADMIN_EMAILS` promotes listed
addresses on sign-in; everyone else is added by an admin under **Staff → People** by email,
and the row is adopted the first time that person signs in.

### The public API

`/api/v1` — read-only, anonymous, CORS-open, documented at `/api` and described by
`/api/v1/openapi.json`. The site reads the catalog through the same endpoints. Search syntax:
`/help/search`. Exports: `format=ris|bibtex|csv|jsonl` (≤1,000 per request). Bulk: yearly
gzipped JSON Lines at `/api/v1/dumps`, rebuilt from **Staff → Bulk data**.

## Run locally

```bash
pnpm install
cp .dev.vars.example .dev.vars          # fill SESSION_SECRET (openssl rand -hex 32)
pnpm db:migrate:local
pnpm import:build                       # reads ~/Dropbox/kf/code/sips/demo-psyarxiv/public/data
pnpm import:local
pnpm dev                                # http://localhost:4770, sign in at /login
```

`DEV_LOGIN=1` lets `/login` sign in as any address locally (refused unless APP_URL is
localhost). Use `@example.org` addresses for test authors; they are never mailed.

## Deploying

Production only, with wrangler. One-time setup (done for next.psyarxiv.org):

```bash
wrangler d1 create sips-psyarxiv           # id in wrangler.jsonc
wrangler r2 bucket create sips-psyarxiv-files
pnpm db:migrate:remote
pnpm import:build && pnpm import:remote
wrangler secret put SESSION_SECRET
wrangler secret put OIDC_CLIENT_SECRET
```

Then `pnpm run deploy` (not `pnpm deploy`, which is pnpm's own workspace command). New migrations: `pnpm db:migrate:remote` before deploying code that needs
them. After an import, rebuild the bulk files from Staff → Bulk data.

### Version DOIs

Each version accepted here gets a DOI under KF's prefix `10.21428`, minted and deposited by
Doily, KF's DOI service, declared as `kf/doily@1` in `kf.project.jsonc` (`src/worker/dois/`).
The page shows "being registered" until Crossref has it, then the DOI. Doily posts the outcome
to `/api/doi-events`; a cron sweep every ten minutes resends what never reached Doily, and
moderators can send a refused one again from the preprint's moderation page. The Worker needs
`KF_DOILY_URL` and `KF_DOILY_WEBHOOK_SECRET` as secrets; without them DOIs stay pending.
Imported versions keep OSF's `10.31234` DOIs.

The custom domain `next.psyarxiv.org` is declared in `wrangler.jsonc` (`routes`); the
`psyarxiv.org` zone is in KF's Cloudflare account. The KF console client `sips_psyarxiv`
lists `https://next.psyarxiv.org/auth/callback`, `https://www.psyarxiv.org/auth/callback` and
`http://localhost:4770/auth/callback`.

Before cutover: `APP_URL` → `https://www.psyarxiv.org`, `INDEXING` → `on`, add the www custom
domain, decide `EMAIL_TRANSPORT=cloudflare`.

## Moving off OSF: the long-running jobs

Both are safe to stop and restart; each picks up where it stopped.

**OSF scrape** (`tools/osf/scrape.mjs`, run locally, raw pages in `~/psyarxiv-osf`). Every phase
skips what is already on disk; `version_actions` also refetches versions whose saved file
records an error. `scrape.log` there records every request. After a scrape:
`node tools/osf/build.mjs`, then `node tools/import/load.mjs --remote --dir data/import-osf`.
Each import file is one transaction, and the first ones only delete OSF rows, so a load that
fails partway is fixed by running it again from the start. A production load pauses the copy
job below while it runs (D1's file import fails alongside its writes) and resumes it after.

**Manuscript copies** (`src/worker/mirror.ts`, the Worker's per-minute cron). The queue is
`osf_files` (one row per file revision, `pending` until R2 holds it at the length OSF sent),
re-seeded hourly from the import; each run that does anything writes a `mirror_runs` row.
Pages, the API and `citation_pdf_url` serve the copies from `/files/osf/<version>/<n>/<name>`;
the few files OSF refused keep OSF's link. `node tools/osf/mirror-status.mjs` prints the queue, the job's state, recent runs, throughput
and errors. Pause, resume and retry failures from Staff → OSF migration; `MIRROR_FILES`,
`MIRROR_BATCH` and `MIRROR_CONCURRENCY` in `wrangler.jsonc` switch it off or set its pace.
