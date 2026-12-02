-- PsyArXiv sends no email to moderators: they
-- check the staff area, whose sidebar counts what is waiting. The two templates go with the sends.
DELETE FROM message_templates WHERE id IN ('sys-moderators-new-submission', 'sys-moderators-new-withdrawal');
