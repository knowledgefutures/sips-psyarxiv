# Moving off OSF

Two long-running jobs bring PsyArXiv's history over from OSF. Both are safe to stop and restart; each picks up where it stopped.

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
