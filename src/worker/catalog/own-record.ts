/**
 * SQL: the version (`pv`, a `preprint_versions` alias) has its metadata of its own
 * (`version_authors`, `version_subjects` and its row's columns). Every version accepted here
 * does; one imported from OSF does once an import that writes it has run. Until then its record
 * would carry the preprint's current authors and license, so its page shows the preprint's and
 * it gets no `_v<n>` DOI of its own (dois/sync.ts).
 */
export const HAS_OWN_RECORD = (pv = 'pv') =>
  `EXISTS (SELECT 1 FROM version_authors own WHERE own.version_id = ${pv}.id)`
