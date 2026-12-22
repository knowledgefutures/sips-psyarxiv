# Moving off OSF

PsyArXiv's history came over from OSF through a scrape and an import, kept current by a sync until the switchover. The move ended on 2026-12-04; the Worker no longer talks to OSF.

**OSF scrape** (`tools/osf/scrape.mjs`, run locally, raw pages in `~/psyarxiv-osf`). Every phase
skips what is already on disk; `version_actions` also refetches versions whose saved file
records an error. `scrape.log` there records every request. After a scrape:
`node tools/osf/build.mjs`, then load `data/import-osf` (`tools/import/load.mjs`, which loads
staging and local but refuses production: see "Loading into production" below), then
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
site's changes stays until a load finishes.

**Rolling sync** (a per-minute Worker job, `osf-sync.ts`, from 2026-11 until the switchover).
Between imports it brought in what was posted, versioned, edited or withdrawn on OSF. It was
switched off on 2026-12-04 and removed on 2026-12-16 (audit-2026-12-16): turned back on, it would
have rewritten OSF-era versions with OSF's DOIs and titles.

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

**Manuscript copies.** A per-minute Worker job (`mirror.ts`, removed 2026-12-16) copied every
posted version's file revisions from OSF into the store: 107,763 of 107,769 by 2026-10-21. The
copies are listed in `osf_files` and served to pages, the API and `citation_pdf_url`: a PDF beside
its version's page (`/preprint/<id>/v<n>.pdf`, `/v<n>.<r>.pdf` for an earlier file), anything else
from `/files/osf/<version>/<n>/<name>`. The few OSF refused have no file here: their versions say the file is
not available. Files are never served from, or linked to, OSF. Staff → OSF migration shows the
counts.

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
