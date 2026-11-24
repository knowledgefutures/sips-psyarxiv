-- The withdrawal request receipt now goes to every author, not only the person who asked (beta
-- feedback #160), so it can't say "your request". Rewritten only if nobody has edited it under
-- Staff, Message templates since it was seeded (0008).
UPDATE message_templates
SET title = 'Withdrawal request received (to all authors)',
    body = '{{submitterName}} has asked to withdraw "{{title}}" from PsyArXiv. You are receiving this because you are listed as an author.

An admin will review the request, and every author will be notified of the decision by email. The preprint remains public until then. If it is approved, the preprint will be marked as withdrawn; its page and DOI stay, so citations continue to resolve.

If you did not agree to this request, please write to psyarxiv@improvingpsych.org.

The reason given:
{{reason}}',
    updated_at = datetime('now')
WHERE id = 'sys-withdrawal-received' AND updated_at = created_at;
