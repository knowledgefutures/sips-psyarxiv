-- Invitations are now sent by KF Auth with a one-click link (src/worker/invitations.ts), and
-- {{invitation_url}} marks where the link goes. Update the two invitation templates to use it,
-- but only where an admin has not edited them (updated_at still equals created_at): an edited
-- template keeps its wording, and KF adds an "Accept invitation" button to a body without the
-- placeholder.
UPDATE message_templates SET body = 'Dear {{recipientName}},

You have been added as a moderator of PsyArXiv. Use the link below to sign in with this email address. If you do not yet have a Knowledge Futures account, it creates one.

{{invitation_url}}

Guidance on reviewing submissions is on the How decisions work page in the moderation area.'
WHERE id = 'sys-moderator-added' AND updated_at = created_at;
--> statement-breakpoint
UPDATE message_templates SET body = 'Dear {{recipientName}},

You have been invited to test the new PsyArXiv, the preprint server for the psychological sciences operated by the Society for the Improvement of Psychological Science. The new site is in testing and not yet public.

{{invitation_url}}

The link signs you in with this email address ({{email}}) and creates a Knowledge Futures account if you do not have one.

Once you are signed in, a Beta testing feedback control appears in the bottom-right corner of each page. Please use it to tell us about anything that is unclear, incorrect, or missing. You can point to the part of the page your note is about.

Thank you for your help.

The PsyArXiv team'
WHERE id = 'sys-beta-tester-added' AND updated_at = created_at;
