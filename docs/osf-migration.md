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

**Rolling sync** (`src/worker/osf-sync.ts`, the Worker's per-minute cron, on with `OSF_SYNC=1`).
Between imports, what is posted, versioned, edited or withdrawn on OSF comes in by itself. Each
minute the job asks OSF's public API for PsyArXiv versions changed since its watermark, reads each
of those works whole (every public version, its contributors, its file history) and writes that
work's rows in one batch: the rows `build.mjs` writes for it, from the same functions in
`model.mjs`, and the same things this site changed are kept (a claim, a journal article named
here, a withdrawal or removal made here, a version accepted here). New files join the copy queue
below. It stops after about 40 seconds a run; once caught up it looks every fifteen minutes. It sees
only what OSF shows anyone, so pending and rejected submissions, moderators' actions and
withdrawal requests still need a scrape with a provider token. Its watermark and counts are in
`osf_records` (`osf_sync`) and on Staff → OSF migration. A full import after it is still safe: it
replaces these rows like any other OSF rows.

OSF's view and download counts are not part of the sync: OSF gives them one version at a time,
and they keep changing until the switchover. They come in once, from a snapshot taken after OSF
stops counting. That phase takes its versions from the scrape's preprint list, which predates the
sync, so take the snapshot in a fresh folder with a fresh list:
`OSF_OUT=~/psyarxiv-osf-final OSF_API_TOKEN=none node tools/osf/scrape.mjs preprints metrics`, then
`OSF_OUT=~/psyarxiv-osf-final node tools/osf/metrics.mjs` and load it. (Reusing the old folder
without a token would skip the wrong pages: the list is shorter without the rejected and pending
versions, so its pages shift.) That final snapshot was taken 2026-12-04 to 2026-12-06 and loaded
2026-12-06: 67,274 versions. z9hwx_v1 and pcq6a_v1 need sign-in on OSF; their counts came with
the admin token the same day (0 views, OSF's figure). y5v79_v1, dt9p6_v1 and ty68s_v4, hidden on
OSF since, kept November's. Every OSF-era version has OSF counts.

**Loading into production now that the site is live:** never `wrangler d1 execute --file`
(which `tools/import/load.mjs --remote` uses). A file goes through D1's import API, which locks
the database while it runs, and readers fail with "Currently processing an import job"
(2026-12-06, 37 failed requests for one short SELECT). Send each statement with `--command`
instead, in chunks under D1's statement size limit, one at a time.

**Manuscript copies** (`src/worker/mirror.ts`, the Worker's per-minute cron). The queue is
`osf_files` (one row per file revision, `pending` until the store holds it at the length OSF sent),
re-seeded hourly from the import; each run that does anything writes a `mirror_runs` row.
Pages, the API and `citation_pdf_url` serve the copies from `/files/osf/<version>/<n>/<name>`;
the few files OSF refused keep OSF's link. `node tools/osf/mirror-status.mjs` prints the queue, the job's state, recent runs, throughput
and errors. Pause, resume and retry failures from Staff → OSF migration; `MIRROR_FILES`,
`MIRROR_BATCH` and `MIRROR_CONCURRENCY` (production's in `kf.project.jsonc`, defaults in
`wrangler.jsonc`) switch it off or set its pace.

**History manuscripts** (rejected and canceled OSF versions, never posted, so not in that queue).
OSF serves them only to a provider moderator's token, and only through WaterButler
(`files.osf.io/v1/resources/<version>/providers/osfstorage/<file>`); `osf.io/download` refuses.
`OSF_API_TOKEN=… node tools/osf/history-files.mjs --states rejected` copies each to
`files/<sha256>` and sets the submission's file columns, so the review screen shows it to
moderators and admins like an upload. Progress is in `~/psyarxiv-osf-history-files/progress.jsonl`;
a run picks up where the last stopped. A full re-import (`load.mjs`) rewrites OSF submissions
without their files: run the script again after one, which writes those rows again from its progress file.
Run 2026-12-11/12: 8,095 of 8,098 rejected versions copied (9.2 GB); y4nx5_v1 and zanh9_v1 are
deleted on OSF (410), skeqt_v1 fails there with a 500. None of the 1,754 canceled versions has a
file on OSF (they were withdrawn before one was attached).
