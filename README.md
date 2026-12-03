# PsyArXiv

This is the code behind [PsyArXiv](https://www.psyarxiv.org), the preprint server for the
psychological sciences run by the Society for the Improvement of Psychological Science (SIPS).
Knowledge Futures built it to move PsyArXiv off OSF, where it ran until 2026.

It covers the whole service: the public catalog and search, the public API and bulk data,
submission, moderation, versions, withdrawals, and DOI registration through Crossref.

## The pieces

The site is one Cloudflare Worker. The server side is a [Hono](https://hono.dev) app in
`src/worker/`. Data lives in D1 (Cloudflare's SQLite), with full-text search on SQLite's FTS5.
Manuscripts and bulk files go to object storage. The front end is a React single-page app in
`src/`, built with Vite and styled with Tailwind.

Sign-in goes through KF Auth (OpenID Connect), with an emailed code or ORCID, and people can
link their OSF account to claim the preprints they posted there. Roles (author, moderator, admin) are kept in PsyArXiv's own database, not in the
sign-in token.

Some code you'll want to know about early:

- `src/shared/workflow.ts` is the submission state machine. The server checks every action
  against it, and the moderation screens draw their buttons from the same table.
- `src/db/schema.ts` is the database schema (Drizzle). Migrations are plain SQL in
  `src/db/migrations/`.
- `src/worker/routes/v1.ts` is the public API. The site reads the catalog through it too.
- `tools/osf/` holds the scripts that brought PsyArXiv's history over from OSF.

The [docs](docs/) folder goes further:
[architecture.md](docs/architecture.md) covers the data model and roles,
[deploying.md](docs/deploying.md) covers environments and the staging setup,
[dois.md](docs/dois.md) covers DOI registration, and
[osf-migration.md](docs/osf-migration.md) covers the import from OSF.

## Running it locally

You need Node 24 and pnpm.

```bash
pnpm install
cp .dev.vars.example .dev.vars    # then set SESSION_SECRET, e.g. openssl rand -hex 32
pnpm db:migrate:local
pnpm dev                          # http://localhost:4770
```

With `DEV_LOGIN=1` (the default in `.dev.vars.example`) you can sign in at `/login` as any
address, without KF Auth. Sign in as `admin@example.org` to get the admin role. Use
`@example.org` addresses for test authors. Email is logged, never sent, and DOIs go to an
in-memory stand-in for the registration service.

The local database starts empty. You can submit a preprint, then accept it from the staff
pages, to get something into the catalog.

## Tests

`pnpm test` runs the tests. `pnpm check` runs the type check, the format check, the linter, the tests, and a
production build, and should pass before anything is merged.

## Deploying

The [KF Console](https://console.knowledgefutures.org) deploys the site from this repository:
`kf.project.jsonc` describes the environments, and `wrangler.jsonc` describes the Worker. A push
to `main` deploys staging. A `v*` tag deploys production. The console applies database
migrations before the new code goes live. See [deploying.md](docs/deploying.md) for the details.

## Contributing

Issues and pull requests are welcome. Please keep changes small and focused, and run
`pnpm check` first. The site has to meet WCAG 2 AA, so every control needs a label, focus has
to stay visible, and color can't be the only way something is shown.

## Security

If you find a security problem, please report it privately through GitHub's "Report a
vulnerability" button on this repository's Security tab rather than in a public issue.

## License

[MIT](LICENSE)
