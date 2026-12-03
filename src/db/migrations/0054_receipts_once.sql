-- Receipts go to each author once, on the first submit that lists them; decisions go to the
-- submitter and the corresponding author (src/worker/notify.ts). The receipts no longer promise
-- every author the decision. Bodies are rewritten only if nobody has edited them under
-- Staff, Message templates since they were seeded (0008), as in 0029; the titles say who gets
-- each and follow the code.
UPDATE message_templates
SET body = '{{submitterName}} submitted "{{title}}" to PsyArXiv and listed you as an author.

PsyArXiv reviews submissions before they are posted. A volunteer moderator will review this one, usually within 24 to 72 hours. The decision will be emailed to the submitter and the corresponding author.

If you should not be listed as an author of this preprint, please reply to this message.',
    updated_at = datetime('now')
WHERE id = 'sys-submission-received' AND updated_at = created_at;
--> statement-breakpoint
UPDATE message_templates
SET body = '{{submitterName}} submitted version {{version}} of "{{title}}" to PsyArXiv. You are listed as an author.

A volunteer moderator will review the new version, usually within 24 to 72 hours. The current version remains public in the meantime. The decision will be emailed to the submitter and the corresponding author.',
    updated_at = datetime('now')
WHERE id = 'sys-version-received' AND updated_at = created_at;
--> statement-breakpoint
UPDATE message_templates SET title = 'Submission received (to the submitter and every author)'
WHERE id = 'sys-submission-received';
--> statement-breakpoint
UPDATE message_templates SET title = 'New version received (to the submitter and authors added since)'
WHERE id = 'sys-version-received';
--> statement-breakpoint
UPDATE message_templates SET title = 'Resubmission received (to the submitter)'
WHERE id = 'sys-resubmission-received';
