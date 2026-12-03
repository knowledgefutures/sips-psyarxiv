-- OSF's API returns every string its users typed HTML-escaped, and the import and the sync stored
-- them that way: pages showed `p &lt; .001` and `Urbach &amp; Kutas`, and links with `&amp;`
-- between query parameters went to the wrong address. Import and sync now unescape what OSF sends
-- (tools/osf/model.mjs, unescapeOsf); this repairs what is stored. Each value is unescaped once:
-- `&amp;` goes last, so a writer's literal `&amp;lt;` becomes `&lt;`. JSON columns get `\"` for
-- `&quot;`, so they stay valid JSON. Then the search index is rewritten for the preprints whose
-- indexed text changed, with the worker's own query (src/worker/catalog/fts.ts).
CREATE TABLE `unescape_fts` (`seq` integer PRIMARY KEY);
--> statement-breakpoint
INSERT OR IGNORE INTO `unescape_fts` (`seq`)
SELECT p.seq FROM preprints p WHERE (p.title LIKE '%&amp;%' OR p.title LIKE '%&lt;%' OR p.title LIKE '%&gt;%' OR p.title LIKE '%&quot;%' OR p.title LIKE '%&#39;%' OR p.title LIKE '%&apos;%') OR (p.abstract LIKE '%&amp;%' OR p.abstract LIKE '%&lt;%' OR p.abstract LIKE '%&gt;%' OR p.abstract LIKE '%&quot;%' OR p.abstract LIKE '%&#39;%' OR p.abstract LIKE '%&apos;%') OR (p.tags LIKE '%&amp;%' OR p.tags LIKE '%&lt;%' OR p.tags LIKE '%&gt;%' OR p.tags LIKE '%&quot;%' OR p.tags LIKE '%&#39;%' OR p.tags LIKE '%&apos;%')
  OR EXISTS (SELECT 1 FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
    WHERE pa.preprint_id = p.id AND (pe.name LIKE '%&amp;%' OR pe.name LIKE '%&lt;%' OR pe.name LIKE '%&gt;%' OR pe.name LIKE '%&quot;%' OR pe.name LIKE '%&#39;%' OR pe.name LIKE '%&apos;%'));
--> statement-breakpoint
UPDATE `preprints` SET
  `title` = replace(replace(replace(replace(replace(replace(`title`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `abstract` = replace(replace(replace(replace(replace(replace(`abstract`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `coi_statement` = replace(replace(replace(replace(replace(replace(`coi_statement`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `withdrawal_reason` = replace(replace(replace(replace(replace(replace(`withdrawal_reason`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `first_author` = replace(replace(replace(replace(replace(replace(`first_author`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `data_links` = replace(replace(replace(replace(replace(replace(`data_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `prereg_links` = replace(replace(replace(replace(replace(replace(`prereg_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `materials_links` = replace(replace(replace(replace(replace(replace(`materials_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `tags` = replace(replace(replace(replace(replace(replace(`tags`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`title` LIKE '%&amp;%' OR `title` LIKE '%&lt;%' OR `title` LIKE '%&gt;%' OR `title` LIKE '%&quot;%' OR `title` LIKE '%&#39;%' OR `title` LIKE '%&apos;%')
  OR (`abstract` LIKE '%&amp;%' OR `abstract` LIKE '%&lt;%' OR `abstract` LIKE '%&gt;%' OR `abstract` LIKE '%&quot;%' OR `abstract` LIKE '%&#39;%' OR `abstract` LIKE '%&apos;%')
  OR (`coi_statement` LIKE '%&amp;%' OR `coi_statement` LIKE '%&lt;%' OR `coi_statement` LIKE '%&gt;%' OR `coi_statement` LIKE '%&quot;%' OR `coi_statement` LIKE '%&#39;%' OR `coi_statement` LIKE '%&apos;%')
  OR (`withdrawal_reason` LIKE '%&amp;%' OR `withdrawal_reason` LIKE '%&lt;%' OR `withdrawal_reason` LIKE '%&gt;%' OR `withdrawal_reason` LIKE '%&quot;%' OR `withdrawal_reason` LIKE '%&#39;%' OR `withdrawal_reason` LIKE '%&apos;%')
  OR (`first_author` LIKE '%&amp;%' OR `first_author` LIKE '%&lt;%' OR `first_author` LIKE '%&gt;%' OR `first_author` LIKE '%&quot;%' OR `first_author` LIKE '%&#39;%' OR `first_author` LIKE '%&apos;%')
  OR (`data_links` LIKE '%&amp;%' OR `data_links` LIKE '%&lt;%' OR `data_links` LIKE '%&gt;%' OR `data_links` LIKE '%&quot;%' OR `data_links` LIKE '%&#39;%' OR `data_links` LIKE '%&apos;%')
  OR (`prereg_links` LIKE '%&amp;%' OR `prereg_links` LIKE '%&lt;%' OR `prereg_links` LIKE '%&gt;%' OR `prereg_links` LIKE '%&quot;%' OR `prereg_links` LIKE '%&#39;%' OR `prereg_links` LIKE '%&apos;%')
  OR (`materials_links` LIKE '%&amp;%' OR `materials_links` LIKE '%&lt;%' OR `materials_links` LIKE '%&gt;%' OR `materials_links` LIKE '%&quot;%' OR `materials_links` LIKE '%&#39;%' OR `materials_links` LIKE '%&apos;%')
  OR (`tags` LIKE '%&amp;%' OR `tags` LIKE '%&lt;%' OR `tags` LIKE '%&gt;%' OR `tags` LIKE '%&quot;%' OR `tags` LIKE '%&#39;%' OR `tags` LIKE '%&apos;%');
--> statement-breakpoint
UPDATE `preprint_versions` SET
  `title` = replace(replace(replace(replace(replace(replace(`title`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `abstract` = replace(replace(replace(replace(replace(replace(`abstract`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `coi_statement` = replace(replace(replace(replace(replace(replace(`coi_statement`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `withdrawal_reason` = replace(replace(replace(replace(replace(replace(`withdrawal_reason`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `file_name` = replace(replace(replace(replace(replace(replace(`file_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `data_links` = replace(replace(replace(replace(replace(replace(`data_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `prereg_links` = replace(replace(replace(replace(replace(replace(`prereg_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `materials_links` = replace(replace(replace(replace(replace(replace(`materials_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `supplement_links` = replace(replace(replace(replace(replace(replace(`supplement_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `tags` = replace(replace(replace(replace(replace(replace(`tags`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`title` LIKE '%&amp;%' OR `title` LIKE '%&lt;%' OR `title` LIKE '%&gt;%' OR `title` LIKE '%&quot;%' OR `title` LIKE '%&#39;%' OR `title` LIKE '%&apos;%')
  OR (`abstract` LIKE '%&amp;%' OR `abstract` LIKE '%&lt;%' OR `abstract` LIKE '%&gt;%' OR `abstract` LIKE '%&quot;%' OR `abstract` LIKE '%&#39;%' OR `abstract` LIKE '%&apos;%')
  OR (`coi_statement` LIKE '%&amp;%' OR `coi_statement` LIKE '%&lt;%' OR `coi_statement` LIKE '%&gt;%' OR `coi_statement` LIKE '%&quot;%' OR `coi_statement` LIKE '%&#39;%' OR `coi_statement` LIKE '%&apos;%')
  OR (`withdrawal_reason` LIKE '%&amp;%' OR `withdrawal_reason` LIKE '%&lt;%' OR `withdrawal_reason` LIKE '%&gt;%' OR `withdrawal_reason` LIKE '%&quot;%' OR `withdrawal_reason` LIKE '%&#39;%' OR `withdrawal_reason` LIKE '%&apos;%')
  OR (`file_name` LIKE '%&amp;%' OR `file_name` LIKE '%&lt;%' OR `file_name` LIKE '%&gt;%' OR `file_name` LIKE '%&quot;%' OR `file_name` LIKE '%&#39;%' OR `file_name` LIKE '%&apos;%')
  OR (`data_links` LIKE '%&amp;%' OR `data_links` LIKE '%&lt;%' OR `data_links` LIKE '%&gt;%' OR `data_links` LIKE '%&quot;%' OR `data_links` LIKE '%&#39;%' OR `data_links` LIKE '%&apos;%')
  OR (`prereg_links` LIKE '%&amp;%' OR `prereg_links` LIKE '%&lt;%' OR `prereg_links` LIKE '%&gt;%' OR `prereg_links` LIKE '%&quot;%' OR `prereg_links` LIKE '%&#39;%' OR `prereg_links` LIKE '%&apos;%')
  OR (`materials_links` LIKE '%&amp;%' OR `materials_links` LIKE '%&lt;%' OR `materials_links` LIKE '%&gt;%' OR `materials_links` LIKE '%&quot;%' OR `materials_links` LIKE '%&#39;%' OR `materials_links` LIKE '%&apos;%')
  OR (`supplement_links` LIKE '%&amp;%' OR `supplement_links` LIKE '%&lt;%' OR `supplement_links` LIKE '%&gt;%' OR `supplement_links` LIKE '%&quot;%' OR `supplement_links` LIKE '%&#39;%' OR `supplement_links` LIKE '%&apos;%')
  OR (`tags` LIKE '%&amp;%' OR `tags` LIKE '%&lt;%' OR `tags` LIKE '%&gt;%' OR `tags` LIKE '%&quot;%' OR `tags` LIKE '%&#39;%' OR `tags` LIKE '%&apos;%');
--> statement-breakpoint
UPDATE `submissions` SET
  `title` = replace(replace(replace(replace(replace(replace(`title`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `abstract` = replace(replace(replace(replace(replace(replace(`abstract`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `coi_statement` = replace(replace(replace(replace(replace(replace(`coi_statement`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `file_name` = replace(replace(replace(replace(replace(replace(`file_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `change_note` = replace(replace(replace(replace(replace(replace(`change_note`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `data_links` = replace(replace(replace(replace(replace(replace(`data_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `prereg_links` = replace(replace(replace(replace(replace(replace(`prereg_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `materials_links` = replace(replace(replace(replace(replace(replace(`materials_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `supplement_links` = replace(replace(replace(replace(replace(replace(`supplement_links`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `tags` = replace(replace(replace(replace(replace(replace(`tags`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`title` LIKE '%&amp;%' OR `title` LIKE '%&lt;%' OR `title` LIKE '%&gt;%' OR `title` LIKE '%&quot;%' OR `title` LIKE '%&#39;%' OR `title` LIKE '%&apos;%')
  OR (`abstract` LIKE '%&amp;%' OR `abstract` LIKE '%&lt;%' OR `abstract` LIKE '%&gt;%' OR `abstract` LIKE '%&quot;%' OR `abstract` LIKE '%&#39;%' OR `abstract` LIKE '%&apos;%')
  OR (`coi_statement` LIKE '%&amp;%' OR `coi_statement` LIKE '%&lt;%' OR `coi_statement` LIKE '%&gt;%' OR `coi_statement` LIKE '%&quot;%' OR `coi_statement` LIKE '%&#39;%' OR `coi_statement` LIKE '%&apos;%')
  OR (`file_name` LIKE '%&amp;%' OR `file_name` LIKE '%&lt;%' OR `file_name` LIKE '%&gt;%' OR `file_name` LIKE '%&quot;%' OR `file_name` LIKE '%&#39;%' OR `file_name` LIKE '%&apos;%')
  OR (`change_note` LIKE '%&amp;%' OR `change_note` LIKE '%&lt;%' OR `change_note` LIKE '%&gt;%' OR `change_note` LIKE '%&quot;%' OR `change_note` LIKE '%&#39;%' OR `change_note` LIKE '%&apos;%')
  OR (`data_links` LIKE '%&amp;%' OR `data_links` LIKE '%&lt;%' OR `data_links` LIKE '%&gt;%' OR `data_links` LIKE '%&quot;%' OR `data_links` LIKE '%&#39;%' OR `data_links` LIKE '%&apos;%')
  OR (`prereg_links` LIKE '%&amp;%' OR `prereg_links` LIKE '%&lt;%' OR `prereg_links` LIKE '%&gt;%' OR `prereg_links` LIKE '%&quot;%' OR `prereg_links` LIKE '%&#39;%' OR `prereg_links` LIKE '%&apos;%')
  OR (`materials_links` LIKE '%&amp;%' OR `materials_links` LIKE '%&lt;%' OR `materials_links` LIKE '%&gt;%' OR `materials_links` LIKE '%&quot;%' OR `materials_links` LIKE '%&#39;%' OR `materials_links` LIKE '%&apos;%')
  OR (`supplement_links` LIKE '%&amp;%' OR `supplement_links` LIKE '%&lt;%' OR `supplement_links` LIKE '%&gt;%' OR `supplement_links` LIKE '%&quot;%' OR `supplement_links` LIKE '%&#39;%' OR `supplement_links` LIKE '%&apos;%')
  OR (`tags` LIKE '%&amp;%' OR `tags` LIKE '%&lt;%' OR `tags` LIKE '%&gt;%' OR `tags` LIKE '%&quot;%' OR `tags` LIKE '%&#39;%' OR `tags` LIKE '%&apos;%');
--> statement-breakpoint
UPDATE `people` SET
  `name` = replace(replace(replace(replace(replace(replace(`name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `given_name` = replace(replace(replace(replace(replace(replace(`given_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `family_name` = replace(replace(replace(replace(replace(replace(`family_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `affiliation` = replace(replace(replace(replace(replace(replace(`affiliation`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `profile` = replace(replace(replace(replace(replace(replace(`profile`, '&lt;', '<'), '&gt;', '>'), '&quot;', '\"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`name` LIKE '%&amp;%' OR `name` LIKE '%&lt;%' OR `name` LIKE '%&gt;%' OR `name` LIKE '%&quot;%' OR `name` LIKE '%&#39;%' OR `name` LIKE '%&apos;%')
  OR (`given_name` LIKE '%&amp;%' OR `given_name` LIKE '%&lt;%' OR `given_name` LIKE '%&gt;%' OR `given_name` LIKE '%&quot;%' OR `given_name` LIKE '%&#39;%' OR `given_name` LIKE '%&apos;%')
  OR (`family_name` LIKE '%&amp;%' OR `family_name` LIKE '%&lt;%' OR `family_name` LIKE '%&gt;%' OR `family_name` LIKE '%&quot;%' OR `family_name` LIKE '%&#39;%' OR `family_name` LIKE '%&apos;%')
  OR (`affiliation` LIKE '%&amp;%' OR `affiliation` LIKE '%&lt;%' OR `affiliation` LIKE '%&gt;%' OR `affiliation` LIKE '%&quot;%' OR `affiliation` LIKE '%&#39;%' OR `affiliation` LIKE '%&apos;%')
  OR (`profile` LIKE '%&amp;%' OR `profile` LIKE '%&lt;%' OR `profile` LIKE '%&gt;%' OR `profile` LIKE '%&quot;%' OR `profile` LIKE '%&#39;%' OR `profile` LIKE '%&apos;%');
--> statement-breakpoint
UPDATE `version_authors` SET
  `name` = replace(replace(replace(replace(replace(replace(`name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `given_name` = replace(replace(replace(replace(replace(replace(`given_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `family_name` = replace(replace(replace(replace(replace(replace(`family_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `affiliation` = replace(replace(replace(replace(replace(replace(`affiliation`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`name` LIKE '%&amp;%' OR `name` LIKE '%&lt;%' OR `name` LIKE '%&gt;%' OR `name` LIKE '%&quot;%' OR `name` LIKE '%&#39;%' OR `name` LIKE '%&apos;%')
  OR (`given_name` LIKE '%&amp;%' OR `given_name` LIKE '%&lt;%' OR `given_name` LIKE '%&gt;%' OR `given_name` LIKE '%&quot;%' OR `given_name` LIKE '%&#39;%' OR `given_name` LIKE '%&apos;%')
  OR (`family_name` LIKE '%&amp;%' OR `family_name` LIKE '%&lt;%' OR `family_name` LIKE '%&gt;%' OR `family_name` LIKE '%&quot;%' OR `family_name` LIKE '%&#39;%' OR `family_name` LIKE '%&apos;%')
  OR (`affiliation` LIKE '%&amp;%' OR `affiliation` LIKE '%&lt;%' OR `affiliation` LIKE '%&gt;%' OR `affiliation` LIKE '%&quot;%' OR `affiliation` LIKE '%&#39;%' OR `affiliation` LIKE '%&apos;%');
--> statement-breakpoint
UPDATE `submission_authors` SET
  `name` = replace(replace(replace(replace(replace(replace(`name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `given_name` = replace(replace(replace(replace(replace(replace(`given_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `family_name` = replace(replace(replace(replace(replace(replace(`family_name`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
  `affiliation` = replace(replace(replace(replace(replace(replace(`affiliation`, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')
WHERE (`name` LIKE '%&amp;%' OR `name` LIKE '%&lt;%' OR `name` LIKE '%&gt;%' OR `name` LIKE '%&quot;%' OR `name` LIKE '%&#39;%' OR `name` LIKE '%&apos;%')
  OR (`given_name` LIKE '%&amp;%' OR `given_name` LIKE '%&lt;%' OR `given_name` LIKE '%&gt;%' OR `given_name` LIKE '%&quot;%' OR `given_name` LIKE '%&#39;%' OR `given_name` LIKE '%&apos;%')
  OR (`family_name` LIKE '%&amp;%' OR `family_name` LIKE '%&lt;%' OR `family_name` LIKE '%&gt;%' OR `family_name` LIKE '%&quot;%' OR `family_name` LIKE '%&#39;%' OR `family_name` LIKE '%&apos;%')
  OR (`affiliation` LIKE '%&amp;%' OR `affiliation` LIKE '%&lt;%' OR `affiliation` LIKE '%&gt;%' OR `affiliation` LIKE '%&quot;%' OR `affiliation` LIKE '%&#39;%' OR `affiliation` LIKE '%&apos;%');
--> statement-breakpoint
DELETE FROM `preprints_fts` WHERE rowid IN (SELECT `seq` FROM `unescape_fts`);
--> statement-breakpoint
INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
SELECT p.seq, p.title, p.abstract,
  coalesce((SELECT group_concat(name, '; ') FROM (
    SELECT pe.name FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
    WHERE pa.preprint_id = p.id ORDER BY pa.position)), ''),
  coalesce((SELECT group_concat(value, '; ') FROM json_each(p.tags)), ''),
  coalesce((SELECT group_concat(s.name, '; ') FROM preprint_subjects ps
    JOIN subjects s ON s.id = ps.subject_id WHERE ps.preprint_id = p.id), '')
FROM preprints p WHERE p.seq IN (SELECT `seq` FROM `unescape_fts`) AND p.purged_at IS NULL;
--> statement-breakpoint
-- Lists, facets and keyword counts are recomputed, as after any change (catalog/aggregates.ts).
INSERT INTO `catalog_aggregates` (`key`, `value`, `computed_at`) VALUES ('changed', 'null', datetime('now'))
  ON CONFLICT(`key`) DO UPDATE SET `value` = excluded.`value`, `computed_at` = excluded.`computed_at`;
--> statement-breakpoint
DROP TABLE `unescape_fts`;
