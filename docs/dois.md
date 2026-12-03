# DOIs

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
metadata" in [architecture.md](architecture.md)) gets no new DOI, since its record would carry today's authors and license; the base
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

**OSF DOIs never registered.** An imported version shows the DOI OSF gave it, and nothing above
sends it again. Some never reached Crossref: 151 found in the audit of 2026-11-19, and every
version OSF accepted after COS lost the `10.31234` prefix on 2026-12-02. Admins find them under
Staff → DOIs, "OSF DOIs never registered" (`src/worker/dois/osf-unregistered.ts`): OSF versions
posted since a date, or pasted DOIs, checked with doi.org; "Queue" adds a DOI row for each one
doi.org does not know, and the sweep deposits it under the same name. Only a published OSF version
whose DOI is exactly `<DOI_PREFIX>/osf.io/<id>_v<n>`, with a record of its own and no DOI row, is
taken, so this does nothing on a copy under another prefix. In live mode Doily refuses a name
Crossref has, so one registered in between is refused, not overwritten.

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
Production sets `10.31234` and declares `kf/doily@1` in live mode with SIPS's Crossref login
(from 2026-12-03); until KF approves live mode and the prefix in Doily, its DOIs wait and go out
once approved. It never uses `10.21428`. A change applies to DOIs
not yet sent; a DOI already made keeps its form. A value that is not a prefix sends nothing
until it is fixed; the logs and a banner on Staff → DOIs name the setting, while Doily's events
and `/api/dois/:id` keep working.

Each version's DOI resolves to its version's page under `APP_URL`, the base to the preprint's.
In live mode (or while Doily's mode cannot be confirmed) nothing is sent unless `APP_URL` is an https address with a public host;
in test and simulated mode a local one is fine. A public site whose Doily project is not live
says on Staff → DOIs that the DOIs it makes are test DOIs.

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
