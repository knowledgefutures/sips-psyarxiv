-- Feedback stays after the beta: the invitation no longer speaks of testing. Its name changes
-- everywhere; its subject and body only where an admin has not edited them (updated_at still
-- equals created_at), as in 0014. The id stays `sys-beta-tester-added`, which
-- EMAIL_SEND_TEMPLATES names.
UPDATE message_templates SET title = 'Invited to send feedback (to the person)'
WHERE id = 'sys-beta-tester-added';
--> statement-breakpoint
UPDATE message_templates SET subject = 'You are invited to send feedback on PsyArXiv', body = 'Dear {{recipientName}},

You have been invited to send feedback on PsyArXiv, the preprint server for the psychological sciences operated by the Society for the Improvement of Psychological Science.

{{invitation_url}}

The link signs you in with this email address ({{email}}) and creates an account if you do not have one.

Once you are signed in, a Feedback button appears in the bottom-right corner of each page. Please use it to tell us about anything that is unclear, incorrect, or missing. You can point to the part of the page your note is about.

Thank you for your help.

The PsyArXiv team'
WHERE id = 'sys-beta-tester-added' AND updated_at = created_at;
--> statement-breakpoint
-- The moderator invitation pointed at "the moderation area", now the staff area.
UPDATE message_templates SET body = replace(body,
  'Guidance on reviewing submissions is on the How decisions work page in the moderation area.',
  'Guidance on reviewing submissions is on the How moderation works page, linked from the staff area.')
WHERE id = 'sys-moderator-added' AND updated_at = created_at;
