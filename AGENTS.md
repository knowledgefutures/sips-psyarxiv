# PsyArXiv — working notes

The new PsyArXiv: public catalog, search, API, submission, moderation and withdrawal, as one
Cloudflare Worker, deployed by the KF Console (`kf.project.jsonc`: staging on `main`, production on
`v*` tags). Hono + D1 + `kf/storage@1` + KF sign-in. **Read `README.md` and `docs/` first.**

## Layout

- `src/worker/` — the Worker (Hono). `index.ts` is assembly only; handlers in `routes/`,
  access rules in `middleware.ts`, files in `files.ts`, catalog reads in `catalog/`.
  - `catalog/query.ts` — the search syntax → FTS5. `catalog/search.ts` — search, facets,
    records. `catalog/export.ts` — RIS/BibTeX/CSV/JSONL. `catalog/dumps.ts` — bulk files.
  - `routes/v1.ts` — the public API. The SPA reads the catalog through it too.
- `src/db/` — Drizzle schema and migrations. `preprints_fts` is a virtual table in a custom
  migration (`0001_fts.sql`), so Drizzle doesn't know it; write it through raw SQL.
- `src/shared/` — rules both sides import: `roles.ts` (ladder), `workflow.ts` (the
  submission state machine, the checklist, preprint actions).
- Everything else under `src/` is the SPA: `routes/**` are pages (filesystem routing,
  `[param]`, `_`-prefixed files are not routes), `components/`, `layouts/`, `lib/`.
- News (`/news`) is Markdown in `news_posts`, written in a TipTap editor under Staff → News
  (`routes/staff/news/`, API in `src/worker/routes/news.ts`). What the editor can make is
  `src/shared/news-markdown.ts`; a test checks every stored post survives it unchanged.
- Moderation and administration are one staff area under `/staff` (`routes/staff/`): a
  sidebar (`components/staff/StaffShell.tsx`) in groups, moderators seeing Moderation,
  admins everything. Old `/moderation` and `/admin` paths redirect (`App.tsx`). Staff pages
  have titles, not explanatory subtitles: the people using them use them every day.

## Rules this codebase depends on

**No SSR.** Static SPA with `not_found_handling: single-page-application`. Every request runs
the Worker first (`run_worker_first: true`): it sets the security and cache headers (the console
ignores `_headers`), and `routes/pages.ts` injects citation meta for Google Scholar into preprint
pages. What no route handles goes to the static files, and from there to the SPA shell.

**Roles come from the `users` row, never from the OIDC token.** Ladder: author < moderator <
admin. Always `atLeast(role, 'moderator')` / `isModerator()`, never `===`. An admin adds people
by email; the row is adopted on first sign-in (`loadUser`).

**The state machine is `src/shared/workflow.ts`.** Endpoints check `canTake(action, state)`;
buttons are drawn from the same table. No decision is preselected.

**Everything that happens is an `events` row** (entity, actor, kind, from/to state, public
message, private note, data). Decisions, flags, moderator discussion, withdrawal threads.

**D1 binds at most 100 parameters per statement.** Pass id lists as one JSON parameter and
read them with `json_each(?)`; see `catalog/search.ts`. Otherwise `chunk`/`rowChunks` in `d1.ts`.

**FTS joins:** `preprints_fts f CROSS JOIN preprints p ON p.seq = f.rowid` — the CROSS JOIN
pins the order; a plain JOIN let SQLite re-run MATCH per row (10 s vs 10 ms).

**Styling goes through tokens.** Colors, fonts, spacing and radii are CSS variables in
`src/global.css` `:root`; use the Tailwind names (`bg-brand-600`, `text-muted`, `border-line`)
and the component classes (`.page`, `.card`, `.btn .btn-primary`, `.input`, `.label`,
`.badge`, `.link`, `.prose-body`) so a change to a token reaches everything. No raw hex.

**Accessibility is a funder requirement (WCAG 2 AA).** Labels on every control, visible focus,
headings in order, no color-only meaning, alt text.

**Errors:** throw `HttpError(status, message)`; `onError` renders `{ error, statusCode }`.
Bodies are validated with zod via `readBody`.

**Files go through `files(env)`** (`src/worker/storage.ts`, the storage SDK), never an R2
binding: the console refuses `r2_buckets`. Keys: `files/<sha256>`, `osf/<version>/r<n>`,
`dumps/`, `feedback/`.

**A public PDF's address is beside its page**, `/preprint/<id>/v<n>.pdf` (`preprintPdfPath`): Google
Scholar ignores a `citation_pdf_url` in another directory. `/files/…` redirects there for PDFs, and
serves other types and files not public.

**Never `wrangler deploy` or `--remote` migrations.** The console deploys and applies migrations;
per-environment values live in `kf.project.jsonc`, defaults in `wrangler.jsonc`.

**Email** goes through `sendEmail` (`src/worker/email/`) and is always logged.
With `EMAIL_TRANSPORT=log` nothing is sent except the templates listed in
`EMAIL_SEND_TEMPLATES`.

**Staging is marked and relays feedback.** A banner shows on a `staging.` or `staging-` host (`isStaging`), and
staging's Feedback button files notes in production's list through a token relay with no shared
secret (`src/worker/feedback.ts`, docs/deploying.md, "The feedback relay"). Keep `FEEDBACK_RELAY_URL` (staging)
and `FEEDBACK_RELAY_FROM` (production) pointing at each other; production never fetches from
anywhere else.

**Local sign-in:** `pnpm dev`, then `/login` (or `/auth/dev-login?email=…`). Only with
`DEV_LOGIN=1` on localhost. `BOOTSTRAP_ADMIN_EMAILS` (`admin@example.org` in
`.dev.vars.example`) makes that address an admin.

## Commands

`pnpm dev` (build SPA + `wrangler dev` on :4770), `pnpm check` (types, format, lint, tests, build),
`pnpm db:generate`, `pnpm db:migrate:local`, `pnpm import:local`.
Commits: plain messages, no co-author trailers.
