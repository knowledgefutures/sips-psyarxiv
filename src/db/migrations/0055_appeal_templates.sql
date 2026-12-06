-- Saved messages for answering an appeal, as the decisions have (feedback #223, Kailey Lawson,
-- 2026-12-05). Admins pick one in the Appeal panel and can edit them under Staff, Message
-- templates. "Revision needed" is an accepted appeal: the submission goes back to the queue,
-- and the moderator then requests revisions.
INSERT OR IGNORE INTO message_templates (id, kind, title, body, position) VALUES
('appeal-accepted', 'appeal_accept', 'Appeal accepted',
'Thanks for your patience as our team processed your appeal. The appeals team reviewed your submission and has overturned the initial rejection. Thank you for bringing this oversight to our attention and allowing us to correct the record.', 0),
('appeal-accepted-revision', 'appeal_accept', 'Appeal accepted, revision needed',
'Thanks for your patience as our team processed your appeal. The appeals team reviewed your submission and has overturned the initial rejection. Unfortunately, the paper cannot yet be accepted given the lack of a contact email. Please resubmit the paper with a contact email. For more information on PsyArXiv requirements, see our full policies at www.psyarxiv.org/about/policies. Thank you for bringing this oversight to our attention and allowing us to correct the error.', 1),
('appeal-rejected-repository', 'appeal_reject', 'Appeal rejected, on another repository',
'Thanks for your patience as our team processed your appeal. The appeals team reviewed your message and given that it exists at another repository (i.e., Zenodo) and already has a DOI, so it is not suitable for inclusion in our repository. This decision is final; please do not resubmit.', 0),
('appeal-rejected-no-prior-pubs', 'appeal_reject', 'Appeal rejected, no prior publications',
'Thanks for your patience as our team processed your appeal. The appeals team reviewed your comments and, unfortunately, is unable to overturn the initial decision. For submissions in this format, we only accept work from authors who have previously published peer-reviewed work in an academic journal in this particular area. This moderation decision is final; please do not resubmit.', 1);
