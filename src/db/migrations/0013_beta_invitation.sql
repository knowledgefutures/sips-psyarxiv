-- The invitation a beta tester receives when an admin adds them (Admin → People or Feedback).
-- Like the other system emails it is edited under Admin → Message templates; the code falls
-- back to built-in text if it is retired. Placeholders: {{recipientName}}, {{email}}.
INSERT OR IGNORE INTO message_templates (id, kind, title, subject, body, position) VALUES
('sys-beta-tester-added', 'system', 'Invited as a beta tester (to the tester)', 'You are invited to test the new PsyArXiv',
'Dear {{recipientName}},

You have been invited to test the new PsyArXiv, the preprint server for the psychological sciences operated by the Society for the Improvement of Psychological Science. The new site is in testing and not yet public.

To take part, sign in at the address below with a Knowledge Futures account using this email address ({{email}}). If you do not have an account, you can create one when you sign in.

Once you are signed in, a Beta testing feedback control appears in the bottom-right corner of each page. Please use it to tell us about anything that is unclear, incorrect, or missing. You can point to the part of the page your note is about.

Thank you for your help.

The PsyArXiv team', 7);
