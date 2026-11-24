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

The custom domain `next.psyarxiv.org` is declared in `wrangler.jsonc` (`routes`); the
`psyarxiv.org` zone is in KF's Cloudflare account. The KF console client `sips_psyarxiv`
lists `https://next.psyarxiv.org/auth/callback`, `https://www.psyarxiv.org/auth/callback` and
`http://localhost:4770/auth/callback`.

Before cutover: `APP_URL` → `https://www.psyarxiv.org`, `INDEXING` → `on`, add the www custom
domain, decide `EMAIL_TRANSPORT=cloudflare`, and move Doily to `live` mode (see DOIs).

## DOIs

Each version accepted here gets its own DOI, deposited by Doily, KF's DOI service
(`src/worker/dois/`). Imported versions keep OSF's `10.31234` DOIs. At accept the Worker asks
Doily for the DOI and submits it; Doily deposits with Crossref and the version's DOI is then in
one of three states:

- **Pending:** pages show "DOI being registered".
- **Registered:** pages show the DOI.
- **Refused:** the public sees no DOI line and the author's page says "Not registered yet";
  staff see "Refused" with Doily's reason on the preprint's DOIs panel and under Staff → DOIs,
  with "Send again". A deposit Doily no longer has is refused too, and "Send again" makes it
  afresh.

A registered DOI stays registered whatever later updates do. An update Crossref or Doily
refuses is listed under Staff → DOIs as "Update refused", since Crossref keeps the old record.
A DOI that could not be sent (Doily down, not approved yet, the daily cap) is tried again every
ten minutes and listed at once with the last error and when it happened; when the cause is the
connection or the setup rather than one record, a banner at the top of Staff → DOIs says what it
is and how many DOIs are waiting, and the sidebar counts it.

**Withdrawn and removed.** Withdrawing a preprint sends each version's record again with
Crossref's `status` withdrawn, the date and the public reason, and the title as it reads off the
site ("Withdrawn: …"); nothing else changes. Removing one sends each registered DOI one more
record with `status` removed, the date, the reason and only what the tombstone shows: the title
"Removed preprint" (Crossref requires one), no authors, abstract, licence or journal article.
A DOI the removed preprint never registered gets nothing. Both go through the sweep, so a Doily
outage only delays them, and neither needs what a purge clears. A withdrawal cannot be undone.

**What the DOI looks like** is two settings in `wrangler.jsonc` `vars` (override them in
`.dev.vars`), since SIPS has not settled it (`src/worker/dois/scheme.ts`):

- `DOI_PREFIX`, the prefix every new DOI is under: `10.21428` by default, KF's and the only
  one the test Doily project is approved for, or PsyArXiv's own `10.31234`. The environment's
  `kf/doily@1` must declare that prefix and no other (the SDK checks), or nothing is sent.
- `DOI_SCHEME`, the DOI's shape:
  - `sibling` (the default): Doily mints an opaque `<prefix>/<random>` for each version.
  - `series`: PsyArXiv names it from the preprint's id and version number, continuing OSF's:
    `<prefix>/osf.io/<id>_v<n>` for a preprint from OSF, and `<prefix>/<id>_v<n>` for one begun
    here (`seriesDoi`). In live mode Doily refuses a name Crossref already has from someone
    else, and the version's DOI is then refused like any other.
  - `child`: each version under a DOI for the whole preprint. Not built: DOIs wait.

Each version lists every earlier version's DOI as `isVersionOf`, whatever the scheme. A change
of setting applies to versions not yet sent; a DOI already made keeps its form. A value that is
not a prefix, or not one of the three schemes, sends nothing until it is fixed; the logs and a
banner on Staff → DOIs name the setting, while Doily's events and `/api/dois/:id` keep working.

Each DOI resolves to its version's page under `APP_URL`. In live mode (or while Doily's mode
cannot be confirmed) nothing is sent unless `APP_URL` is an https address with a public host;
in test and simulated mode a local one is fine. A public site whose Doily project is not live
says on Staff → DOIs that the DOIs it makes are test DOIs, as next.psyarxiv.org does before the
cutover.

**Only a live DOI is real.** Each deposit carries Doily's mode: `simulated` (reaches nothing),
`test` (Crossref's test system; the DOI never resolves) or `live`. Only a DOI registered in
`live` mode goes into `preprint_versions.doi`, which the citation tags, the API and the exports
read. A test or simulated DOI stays in `version_dois` and shows on the version page, the
author's page and the staff panel as "Test DOI, does not resolve", without a link. Once the
project goes live, an admin can use "Register again" on the preprint's DOIs panel to give a
version that only has a test DOI a live one; it refuses a version that already has a live DOI.

Two secrets, from the KF Console's `kf/doily@1` service: `KF_DOILY_URL`
(`https://<instance id>:<secret>@<doily host>/`) and `KF_DOILY_WEBHOOK_SECRET`, which signs the
events Doily posts to `/api/doi-events`. Without `KF_DOILY_URL`, DOIs stay pending, the sweep
logs it, and Staff → DOIs says DOI registration is not set up. The webhook
is optional: the per-minute cron asks Doily about deposits still queued 45 seconds after they
were sent, and a page showing a pending DOI polls `/api/dois/:id`, which asks Doily about that
deposit at most every 15 seconds. The ten-minute sweep resends what never reached Doily.

To run locally:

- **In-process fake:** `KF_DOILY_URL=memory://doily/?prefixes=10.21428` in `.dev.vars` (the
  example's default). It mints at once and registers on submit, in `simulated` mode, so the
  DOI shows as a test DOI. It takes DOIs under the URL's prefixes only (under `DOI_PREFIX` for
  a bare `memory://`), as Doily takes those the manifest declares. It forgets its deposits when
  `wrangler dev` restarts. It counts only when `APP_URL` is on localhost: anywhere else
  Staff → DOIs says DOI registration is not set up.
- **A real Doily:** put the project's `KF_DOILY_URL` in `.dev.vars` (never commit it). A
  project in `test` mode deposits to Crossref's test system. No webhook is needed: the page you
  are watching polls, or run `wrangler dev --test-scheduled` and open
  `/cdn-cgi/handler/scheduled` to run the cron by hand. Deposits point at
  `http://localhost:4770/...`.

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
