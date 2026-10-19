ALTER TABLE `message_templates` ADD `subject` text;--> statement-breakpoint
-- The emails the site sends by itself, editable under Admin -> Messages. The set follows OSF's
-- preprint notifications (osf.io notifications.yaml, Apache-2.0), reworded for PsyArXiv.
-- Fixed ids: the code looks each one up by id and falls back to built-in text if it is retired.
-- Placeholders: {{title}}, {{submitterName}}, {{recipientName}}, {{version}}, {{reason}}, {{url}}.
INSERT OR IGNORE INTO message_templates (id, kind, title, subject, body, position) VALUES
('sys-submission-received', 'system', 'Submission received (to all authors)', 'Received: {{title}}',
'{{submitterName}} submitted "{{title}}" to PsyArXiv and listed you as an author.

PsyArXiv reviews submissions before they are posted. A volunteer moderator will review this one, usually within 24 to 72 hours. You will be notified of the decision by email.

If you should not be listed as an author of this preprint, please reply to this message.', 0),
('sys-version-received', 'system', 'New version received (to all authors)', 'New version received: {{title}}',
'{{submitterName}} submitted version {{version}} of "{{title}}" to PsyArXiv. You are listed as an author.

A volunteer moderator will review the new version, usually within 24 to 72 hours. The current version remains public in the meantime. You will be notified of the decision by email.', 1),
('sys-resubmission-received', 'system', 'Resubmission received (to all authors)', 'Resubmitted: {{title}}',
'{{submitterName}} resubmitted "{{title}}" to PsyArXiv with the requested changes.

A volunteer moderator will review it, usually within 24 to 72 hours. You will be notified of the decision by email.', 2),
('sys-withdrawal-received', 'system', 'Withdrawal request received (to the requester)', 'Withdrawal request received: {{title}}',
'Dear {{recipientName}},

We have received your request to withdraw "{{title}}" from PsyArXiv. A moderator will review it and you will be notified of the decision by email. The preprint remains public until the request is approved.

If it is approved, the preprint will be replaced by a withdrawal notice. Its title, authors, abstract, DOI, and the reason for withdrawal remain public so that citations continue to resolve.

Your reason, as submitted:
{{reason}}', 3),
('sys-moderators-new-submission', 'system', 'New submission (to moderators)', 'New submission: {{title}}',
'{{submitterName}} submitted "{{title}}". It is in the moderation queue.', 4),
('sys-moderators-new-withdrawal', 'system', 'New withdrawal request (to moderators)', 'Withdrawal request: {{title}}',
'{{submitterName}} has asked to withdraw "{{title}}".

Reason given:
{{reason}}', 5),
('sys-moderator-added', 'system', 'Added as a moderator (to the new moderator)', 'You have been added as a PsyArXiv moderator',
'Dear {{recipientName}},

You have been added as a moderator of PsyArXiv. Sign in with this email address to see the moderation queue.

Guidance on reviewing submissions is on the How decisions work page in the moderation area.', 6);
