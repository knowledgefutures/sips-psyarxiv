# PsyArXiv

The new platform for [PsyArXiv](https://psyarxiv.com), the preprint server run by the Society
for the Improvement of Psychological Science (SIPS), built by Knowledge Futures. One
Cloudflare Worker serves the public catalog, search, the public API, submission, moderation
and withdrawal.

- **Prototype:** https://next.psyarxiv.org (not indexed; PsyArXiv's live home is still OSF)
- **Staging:** https://staging-sips-psyarxiv.kfutures.org (a sample of the catalog, KF staff as admins)
- **Later:** https://www.psyarxiv.org at cutover
- Plan and status: `_meta/planning/sips/psyarxiv/_open.md`

## How it fits together

| Piece                                            | Where                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| Worker (Hono): API, auth, files, citation meta   | `src/worker/`                                                          |
| Catalog + workflow store                         | D1, the console's per environment (`src/db/schema.ts`)                 |
| Full-text search                                 | FTS5 table `preprints_fts` (`src/db/migrations/0001_fts.sql`)          |
| Manuscripts (uploads and OSF copies), bulk dumps | `kf/storage@1`, the console's bucket (`src/worker/storage.ts`)         |
| Sign-in                                          | KF console OIDC, client `sips_psyarxiv`                                |
| Email                                            | Workers `send_email` from `notify.psyarxiv.org` (logged only, for now) |
| Site                                             | React SPA in `src/`, served as static assets                           |
| Page counts on readers' pages                    | Gauge (`kf/gauge@1`), loaded by `src/lib/gauge.ts`                     |

The catalog is seeded from the OSF snapshot the demo used (`tools/import/`): 53,074 preprints
(accepted and withdrawn; latest version of each), 83,679 contributors, the subject taxonomy.
The full OSF scrape (every version, account ages, private moderation data once we have the
role) replaces it before launch.

### Roles

`author` (anyone signed in) < `moderator` < `admin`. `BOOTSTRAP_ADMIN_EMAILS` promotes listed
addresses on sign-in, and `BOOTSTRAP_ADMIN_ACCOUNTS` the members of listed KF console accounts
(`kf` on staging); everyone else is added by an admin under **Staff → People** by email,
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

Files: under plain `pnpm dev` they are kept in memory until the dev server restarts. `kf dev`
runs a local store and writes `KF_STORAGE_URL` into `.dev.vars`, so they persist.

## Deploying

The KF Console deploys it (`kf.project.jsonc`, project `sips-psyarxiv`, account `sips`), in
`kf/workers@1`'s wrangler mode: `wrangler.jsonc` says what the Worker is, the manifest says how it
builds and with which values. Nothing here runs `wrangler deploy`.

- **Staging:** every push to `main`, at `staging-sips-psyarxiv.kfutures.org`.
- **Production:** a `v*` tag (`git tag v1.2.3 && git push origin v1.2.3`), at
  `next.psyarxiv.org` and `sips-psyarxiv.kfutures.org` (whose pages move to `APP_URL`).
- **Migrations:** the console applies pending ones from `src/db/migrations` before the new code
  goes up. No `d1 migrations apply --remote`.
- **Rolling back:** `kf rollback -e production`, or the button in the deployment drawer.
- **Secrets:** `.env.staging.enc` and `.env.production.enc` (sops), set with
  `kf secrets set KEY -e staging`; production's file opens with the console's key only. The
  console adds `KF_STORAGE_URL`, `KF_GAUGE_URL` and Whistle's values itself.
- **Databases and bucket:** the console's own, per environment: D1 `kf-sips-psyarxiv--db` and
  `kf-sips-psyarxiv--staging--db`, bucket `kf-sips-psyarxiv` and `kf-sips-psyarxiv--staging`.
  The tools that reach them from a terminal (`tools/import/load.mjs --remote`,
  `tools/osf/mirror-status.mjs`, `tools/import/dumps.mjs`) default to production's; set
  `PSYARXIV_D1` or `PSYARXIV_BUCKET` for staging's.
- **After loading a database from elsewhere:** Staff → Bulk data → Rebuild search index, then
  Rebuild all.
- **Staging's data:** `tools/staging/sample.mjs prod.db` cuts about a thousand preprints from a
  local copy of production, without accounts, submissions, moderation, email or feedback, and
  lists the files to copy. Its header says how to load both.
- **Maintenance:** `READ_ONLY=1` in the environment's vars turns off every write and the cron,
  with a notice on every page.

The KF console clients: `sips_psyarxiv` (production) lists
`https://next.psyarxiv.org/auth/callback`, `https://www.psyarxiv.org/auth/callback` and
`http://localhost:4770/auth/callback`; `sips_psyarxiv_staging` lists
`https://staging-sips-psyarxiv.kfutures.org/auth/callback`.

Before cutover: in production's vars `APP_URL` → `https://www.psyarxiv.org` and `INDEXING` →
`on`, `www.psyarxiv.org` added to its `domains`, and decide `EMAIL_TRANSPORT=cloudflare`.

`psyarxiv.org` hostnames are attached to the Worker by hand, in the Cloudflare dashboard
(Worker → Settings → Domains & Routes); the console's token has no rights on that zone. Keep each
one in production's `domains` as well: the console detaches any custom domain its Worker has
that `domains` doesn't list.

## Moving off OSF: the long-running jobs

Both are safe to stop and restart; each picks up where it stopped.

**OSF scrape** (`tools/osf/scrape.mjs`, run locally, raw pages in `~/psyarxiv-osf`). Every phase
skips what is already on disk; `version_actions` also refetches versions whose saved file
records an error. `scrape.log` there records every request. After a scrape:
`node tools/osf/build.mjs`, then `node tools/import/load.mjs --remote --dir data/import-osf`, then
rebuild the search index from Staff → Bulk data if the load replaced it.
Each import file is one transaction, and the first ones only delete OSF rows, so a load that
fails partway is fixed by running it again from the start. A production load pauses the copy
job below while it runs (D1's file import fails alongside its writes) and resumes it after.

**Manuscript copies** (`src/worker/mirror.ts`, the Worker's per-minute cron). The queue is
`osf_files` (one row per file revision, `pending` until the store holds it at the length OSF sent),
re-seeded hourly from the import; each run that does anything writes a `mirror_runs` row.
Pages, the API and `citation_pdf_url` serve the copies from `/files/osf/<version>/<n>/<name>`;
the few files OSF refused keep OSF's link. `node tools/osf/mirror-status.mjs` prints the queue, the job's state, recent runs, throughput
and errors. Pause, resume and retry failures from Staff → OSF migration; `MIRROR_FILES`,
`MIRROR_BATCH` and `MIRROR_CONCURRENCY` (production's in `kf.project.jsonc`, defaults in
`wrangler.jsonc`) switch it off or set its pace.
