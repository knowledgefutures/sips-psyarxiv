# PsyArXiv

The new platform for [PsyArXiv](https://psyarxiv.com), the preprint server run by the Society
for the Improvement of Psychological Science (SIPS), built by Knowledge Futures. One
Cloudflare Worker serves the public catalog, search, the public API, submission, moderation
and withdrawal.

- **Prototype:** https://next.psyarxiv.org (not indexed; PsyArXiv's live home is still OSF)
- **Staging:** https://staging.psyarxiv.org (a sample of the catalog, KF staff as
  admins, its feedback filed in production's list; see Staging)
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

### Each version's metadata

A version's metadata is its own and never changes once public; a change is a new version
(planning: `sips/psyarxiv/version-model.md`). Accept copies it from the submission onto the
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

- **Staging:** every push to `main`, at `staging.psyarxiv.org` and the console's
  `staging-sips-psyarxiv.kfutures.org` (whose pages move to `APP_URL`).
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
`https://staging.psyarxiv.org/auth/callback` (and the old
`https://staging-sips-psyarxiv.kfutures.org/auth/callback`).

Before cutover: in production's vars `APP_URL` → `https://www.psyarxiv.org` and `INDEXING` →
`on`, `www.psyarxiv.org` added to its `domains`, decide `EMAIL_TRANSPORT=cloudflare`, and move
Doily to `live` mode (see DOIs).

`psyarxiv.org` hostnames are attached to the Worker by hand, in the Cloudflare dashboard
(Worker → Settings → Domains & Routes): `next.` to `kf-sips-psyarxiv`, `staging.` to
`kf-sips-psyarxiv--staging`. The console's token has no rights on that zone. Keep each one in its
environment's `domains` as well: the console detaches any custom domain its Worker has that
`domains` doesn't list.

## Staging

Staging is where people test whole flows (submit, moderate, accept, withdraw) without touching
the real catalog: once production sends email and registers DOIs, an accepted test submission
there would be permanent. What differs from production (`kf.project.jsonc`, `staging`):

- **A banner** across the top of every page says it is staging (`SiteLayout.tsx`). It shows when
  `APP_URL`'s host starts with `staging.` or `staging-` (`isStaging` in `src/worker/hosting.ts`, sent to the
  page as `staging` in `/api/context`), the console's name for a staging host. Everything that
  sticks below the header is offset by `--banner-h`.
- **Email** is logged, never sent: Staff → Email shows every message.
- **DOIs** are Crossref test DOIs under `10.21428` (`kf/doily@1` in test mode).
- **Data** is a sample of the catalog without accounts or personal data (Deploying, "Staging's
  data").
- **Admins** are members of KF's console account (`BOOTSTRAP_ADMIN_ACCOUNTS: kf`). Anyone else
  who should moderate there is added under Staff → People on staging, like on production.
- **Feedback** goes to production's list, below.

### The feedback relay

There is one feedback list, production's (Staff → Feedback). On staging the Feedback button
shows for anyone signed in, and every note is filed in production's list, under the production
account with the same email. Production decides who may file: its own testers and admins
(Staff → Feedback, "Who can submit feedback"), so testers need no setup on staging. Anyone else
is told to ask an admin. In Staff → Feedback a staging note carries a yellow **Staging** badge, its
page link goes to staging, and "View on staging.psyarxiv.org, with the element outlined" opens the page
there with the element outlined (the note travels in the link as `?px-note=`,
`src/lib/relayed-note.ts`, since staging's database doesn't have it). Staging notes take labels
like any other; unlabeled, they are on the launch list.

The code is `src/worker/feedback.ts`; its header is the reference. No secret is shared between
the two. Production collects each note from staging's server, at the address in its own config,
by a one-time token:

1. On staging, `POST /api/me/feedback` puts the note in `feedback_outbox` under the SHA-256 of a
   random 256-bit token (the screenshot under `feedback-outbox/<hash>.txt` in the file store),
   then POSTs only `{ token }` to production's `/api/feedback-relay`.
2. Production fetches `FEEDBACK_RELAY_FROM` + `/api/feedback-relay/<token>`. Staging hands the
   note over once, within two minutes, in one `DELETE … RETURNING`.
3. Production validates every field again, finds the account by email, files the note with
   `site` set to staging's origin (migration 0048), and answers with its number, which staging
   shows. Staging drops the outbox entry and screenshot whatever the answer.

Configuration, both in `kf.project.jsonc` vars (no secrets):

| Environment | Var                   | Value                                       |
| ----------- | --------------------- | ------------------------------------------- |
| staging     | `FEEDBACK_RELAY_URL`  | `https://next.psyarxiv.org` (where to file) |
| production  | `FEEDBACK_RELAY_FROM` | `https://staging.psyarxiv.org`              |

Either unset turns that side off (its relay endpoint answers 404), and staging's button goes back
to filing in staging's own list for its own testers. When production's address changes at
cutover, change `FEEDBACK_RELAY_URL` with it.

What it defends against (tests: `src/worker/feedback.test.ts`): a note posted to production
without staging holding it (production only ever fetches from its configured address, and the
token never reaches a browser); replay (one use, two minutes, only the hash stored); redirects
(`redirect: 'manual'`, so a 3xx is refused, never followed; Workers has no `'error'`); a forged
writer (the email is the signed-in staging account's from KF sign-in, never the request, and not
while an admin is viewing as someone); bad content (lengths, a JPEG data URL, a path on this site,
never `//host` or `/\host`). It trusts staging's server: whoever controls it could file notes in
a tester's name, and nothing more.

When a note won't send, the message comes from the step that failed: "Feedback is filed on
next.psyarxiv.org, where … isn't set up" (not a tester there), "No note is waiting on staging.psyarxiv.org…"
(production couldn't collect it: production's `FEEDBACK_RELAY_FROM`, or the two-minute window),
"Couldn't reach next.psyarxiv.org" (staging's `FEEDBACK_RELAY_URL`, or production is down). The
tester's text stays in the form to send again. To try both sides locally, see `.dev.vars.example`.

## DOIs

Each version accepted here gets its own DOI, and each preprint a base DOI for all its versions,
deposited by Doily, KF's DOI service (`src/worker/dois/`), as OSF has done since 2026-11-03.
Imported versions keep OSF's `10.31234` DOIs. At accept the Worker asks Doily for the version's
DOI and the base and submits them; Doily deposits with Crossref and each DOI is then in one of
three states:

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

**The base DOI** resolves to `/preprint/<id>`, which goes to the latest version, carries the
latest version, and lists every version's DOI as `hasVersion`; each version
names the base and the version before it as `isVersionOf`. The base is sent with the first
version at Accept, and again when a version is accepted, the metadata changes (the journal
article), or the preprint is withdrawn or restored. A preprint gets a base only when it gets a
new version or an edit, never in bulk: the OSF preprints nobody touches have none. When one
does, every version (none once purged) that lacks its `<base>_v<n>` DOI gets one too, its record
read from that version's own metadata: an OSF preprint posted before 2025-01-27 had only its
plain `10.31234/osf.io/<id>`, which was version 1's, and which now becomes the base, so version 1
gets `10.31234/osf.io/<id>_v1`. Its page shows the plain DOI until the new one is registered. A
version imported before the OSF import kept each version's own record (see "Each version's
metadata") gets no new DOI, since its record would carry today's authors and license; the base
still goes, and Staff sees why on the preprint's DOIs panel. Once the import is run again, the
next new version or journal-article change gives it one. Staff
see the base as "All versions" on the DOIs panel and under Staff → DOIs (version 0 in the
routes), with "Send again" and "Register again" as for a version. The latest version's page
shows one DOI, the base, or the version's own while the preprint has none (`sideBoxDoi`); an
older version's page links to the latest instead, and the version history lists each version's
own. Every DOI is written as `https://doi.org/…`, a link once real. The citation tags, the Cite
box and the work's RIS and BibTeX name the base on the latest version once it is real, and the
version's own DOI otherwise (`citationDoi`).

**Withdrawn, files removed, purged, restored.** Withdrawing a preprint sends each version's
record (and the base's) again with Crossref's `status` withdrawn, the date and the public reason,
and the title as it reads off the site ("Withdrawn: …"); nothing else changes. Whether its files
were removed makes no difference to Crossref. Once an admin purges it, a "Send again" sends only
what the purge kept: the title "Withdrawn preprint" (Crossref requires one), the dates, the
reason, no authors, abstract, license or journal article, and a DOI it never registered gets
nothing. An admin can restore a withdrawal made here until it is purged: the records go again
without the status. All of it goes through the sweep, so a Doily outage only delays it.

**What the DOI looks like** (`src/worker/dois/scheme.ts`): PsyArXiv names every DOI, and Doily
only checks it is free. The base is `<prefix>/<id>` for a preprint begun here and
`<prefix>/osf.io/<id>` (OSF's plain DOI) for one from OSF; each version is `<base>_v<n>`
(`baseDoi`, `versionDoi`). New DOIs never contain `osf.io/`; OSF's keep it. In live mode Doily
refuses a name Crossref already has from someone else, and that DOI is then refused like any
other. Every copy names DOIs the same way, so copies sharing one Doily project (a local one and
staging, say) update each other's deposits of the same name.

The prefix is one setting, `DOI_PREFIX` in `wrangler.jsonc` `vars` (override it in
`.dev.vars`): `10.21428` by default, KF's and the only one the test Doily project is approved
for, or PsyArXiv's own `10.31234`. The environment's `kf/doily@1` must declare that prefix and
no other (the SDK checks), or nothing is sent. Staging deposits under `10.21428` in test mode.
Production sets `10.31234` and declares no `kf/doily@1` until COS hands its credentials over,
so its DOIs wait and go out once it does; it never uses `10.21428`. A change applies to DOIs
not yet sent; a DOI already made keeps its form. A value that is not a prefix sends nothing
until it is fixed; the logs and a banner on Staff → DOIs name the setting, while Doily's events
and `/api/dois/:id` keep working.

Each version's DOI resolves to its version's page under `APP_URL`, the base to the preprint's.
In live mode (or while Doily's mode cannot be confirmed) nothing is sent unless `APP_URL` is an https address with a public host;
in test and simulated mode a local one is fine. A public site whose Doily project is not live
says on Staff → DOIs that the DOIs it makes are test DOIs, as next.psyarxiv.org does before the
cutover.

**Only a live DOI is real.** Each deposit carries Doily's mode: `simulated` (reaches nothing),
`test` (Crossref's test system; the DOI never resolves) or `live`. Only a DOI registered in
`live` mode goes into `preprint_versions.doi` (a base's into `preprints.base_doi`, the record's
`baseDoi`), which the citation tags, the API and the exports read. A test or simulated DOI stays in `version_dois` and shows on the version page, the
author's page and the staff panel as "Test DOI, does not resolve", in full but without a link. Once the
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
  example's default). It takes each DOI at once and registers on submit, in `simulated` mode, so the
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
`node tools/osf/build.mjs`, then `node tools/import/load.mjs --remote --dir data/import-osf`, then
rebuild the search index from Staff → Bulk data if the load replaced it, and rebuild the bulk files.
Re-run the build after any change to it, too: it writes each public version's own record
(`version_authors`, `version_subjects` and the version row), which pages and DOI records read.
The load keeps what this site changed on an imported preprint (a version accepted here, a
claim, a base or journal-article DOI, a withdrawal, with its files removed or not). The claim,
the DOIs, and the state go back in the same file as the rows, so a preprint withdrawn here is
never up while the load runs; a version accepted here becomes the current one again at the end.
A purged preprint comes back unpurged, for Staff → Preprints → Files removed to purge again.
An OSF version withdrawn before it was ever posted is a canceled submission, not a preprint
(`isPublic`). `pnpm test` covers its
transformation of one record (`tools/osf/model.mjs`) on small fixtures shaped like the scrape.
Each import file is one transaction, and the first ones only delete OSF rows, a table at a time
and in pieces: D1 gives up on a transaction that rewrites most of the database. A load that
fails partway is fixed by running it again from the start: what the first run kept of this
site's changes stays until a load finishes. A production load pauses the copy
job below while it runs (D1's file import fails alongside its writes) and resumes it after.

**Manuscript copies** (`src/worker/mirror.ts`, the Worker's per-minute cron). The queue is
`osf_files` (one row per file revision, `pending` until the store holds it at the length OSF sent),
re-seeded hourly from the import; each run that does anything writes a `mirror_runs` row.
Pages, the API and `citation_pdf_url` serve the copies from `/files/osf/<version>/<n>/<name>`;
the few files OSF refused keep OSF's link. `node tools/osf/mirror-status.mjs` prints the queue, the job's state, recent runs, throughput
and errors. Pause, resume and retry failures from Staff → OSF migration; `MIRROR_FILES`,
`MIRROR_BATCH` and `MIRROR_CONCURRENCY` (production's in `kf.project.jsonc`, defaults in
`wrangler.jsonc`) switch it off or set its pace.
