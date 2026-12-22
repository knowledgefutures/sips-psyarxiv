# Deploying and staging

The KF Console deploys it (`kf.project.jsonc`, project `sips-psyarxiv`, account `sips`), in
`kf/workers@1`'s wrangler mode: `wrangler.jsonc` says what the Worker is, the manifest says how it
builds and with which values. Nothing here runs `wrangler deploy`.

- **Staging:** every push to `main`, at `staging.psyarxiv.org` and the console's
  `staging-sips-psyarxiv.kfutures.org` (whose pages move to `APP_URL`).
- **Production:** a `v*` tag (`git tag v1.2.3 && git push origin v1.2.3`), at
  `www.psyarxiv.org`; also `next.psyarxiv.org` and `sips-psyarxiv.kfutures.org`, whose pages
  move to `APP_URL`.
- **Migrations:** the console applies pending ones from `src/db/migrations` before the new code
  goes up. No `d1 migrations apply --remote`.
- **Rolling back:** `kf rollback -e production`, or the button in the deployment drawer.
- **Secrets:** `.env.staging.enc` and `.env.production.enc` (sops), set with
  `kf secrets set KEY -e staging`; production's file opens with the console's key only. The
  console adds `KF_STORAGE_URL`, `KF_GAUGE_URL` and Whistle's values itself.
- **ORCID lookups:** `ORCID_READ_TOKEN` is a `/read-public` token of KF's ORCID client (the one
  behind ORCID sign-in, in kf/console), so our reads have a daily limit of their own
  (`src/worker/orcid-api.ts`). It lasts about 20 years; to replace it, POST `client_id`,
  `client_secret`, `grant_type=client_credentials` and `scope=/read-public` to
  `https://orcid.org/oauth/token` and set the `access_token`. Production only: without it, as on
  staging, lookups are anonymous and may answer 429.
- **Databases and bucket:** the console's own, per environment: D1 `kf-sips-psyarxiv--db` and
  `kf-sips-psyarxiv--staging--db`, bucket `kf-sips-psyarxiv` and `kf-sips-psyarxiv--staging`.
  The tools that reach them from a terminal (`tools/import/load.mjs --remote`,
  `tools/osf/history-files.mjs`, `tools/import/dumps.mjs`) name no default: pass `--production`,
  or `PSYARXIV_D1` or `PSYARXIV_BUCKET` for staging's.
- **After loading a database from elsewhere:** Staff → Bulk data → Rebuild search index, then
  Rebuild all.
- **Staging's data:** `tools/staging/sample.mjs prod.db` cuts about a thousand preprints from a
  local copy of production, without accounts, submissions, moderation, email or feedback, and
  lists the files to copy. Its header says how to load both.
- **Maintenance:** `READ_ONLY=1` in the environment's vars turns off every write and the cron,
  with a notice on every page.

Sign-in uses two OAuth clients in the KF Console, `sips_psyarxiv` for production and
`sips_psyarxiv_staging` for staging, each listing its site's `/auth/callback` (production's also
lists `http://localhost:4770/auth/callback`).

`psyarxiv.org` hostnames are attached to the Worker by hand, in the Cloudflare dashboard
(Worker → Settings → Domains & Routes): `www.` and `next.` to `kf-sips-psyarxiv`, `staging.` to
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
- **Data** is a sample of the catalog without accounts or personal data ("Staging's data" above).
- **Admins** are members of KF's console account (`BOOTSTRAP_ADMIN_ACCOUNTS: kf`). Anyone else
  who should moderate there is added under Staff → People on staging, like on production.
- **Feedback** goes to production's list, below.

## The feedback relay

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

| Environment | Var                   | Value                                      |
| ----------- | --------------------- | ------------------------------------------ |
| staging     | `FEEDBACK_RELAY_URL`  | `https://www.psyarxiv.org` (where to file) |
| production  | `FEEDBACK_RELAY_FROM` | `https://staging.psyarxiv.org`             |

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
www.psyarxiv.org, where … isn't set up" (not a tester there), "No note is waiting on staging.psyarxiv.org…"
(production couldn't collect it: production's `FEEDBACK_RELAY_FROM`, or the two-minute window),
"Couldn't reach www.psyarxiv.org" (staging's `FEEDBACK_RELAY_URL`, or production is down). The
tester's text stays in the form to send again. To try both sides locally, see `.dev.vars.example`.
