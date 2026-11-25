-- A preprint may be published as a book chapter or a report as well as a journal article, so the
-- template for declining a withdrawal of a published preprint no longer says "journal". Its name
-- changes everywhere; its body only where an admin has not edited it (updated_at still equals
-- created_at), as in 0026.
UPDATE message_templates SET title = 'Published elsewhere'
WHERE id = 'tpl-decline-request-published';
--> statement-breakpoint
UPDATE message_templates SET body = 'Dear {{authorName}},

Thank you for your request to withdraw "{{title}}". Publication elsewhere is not a reason to withdraw a preprint: instead, add the DOI of the published work to the preprint from your PsyArXiv account, and readers will be directed to it.

Best wishes,
The PsyArXiv moderation team'
WHERE id = 'tpl-decline-request-published' AND updated_at = created_at;
