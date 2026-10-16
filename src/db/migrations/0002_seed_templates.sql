-- The moderators' default message set (crum M13). Admins edit these under Admin → Messages.
--
-- Modelled on what the team described in their recordings: messages grouped by outcome and
-- ordered by frequency ("email and author mismatch are by far the biggest issues"), worded to
-- minimise appeals — out-of-scope rejections rest on the objective ground that no author has
-- published in the area, not on suspected AI authorship.
--
-- Fixed ids and INSERT OR IGNORE, so re-running never duplicates and never overwrites an edit.
-- Placeholders: {{title}}, {{authorName}}, {{url}}.

INSERT OR IGNORE INTO message_templates (id, kind, title, public_reason, body, position) VALUES
('tpl-accept-standard', 'accept', 'Accepted', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. It has been accepted and is now public, with its own DOI:

{{url}}

The DOI may take a few hours to resolve. If you later publish this work in a journal, you can add the publication DOI to the preprint from your PsyArXiv account.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-accept-version', 'accept', 'New version accepted', NULL,
'Dear {{authorName}},

The new version of "{{title}}" has been accepted and is now the current version of your preprint. Earlier versions remain available, each with its own DOI:

{{url}}

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-revise-email', 'revise', 'Missing contact email in the manuscript', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. Before we can accept it, the manuscript itself needs a contact email address for the corresponding author, usually on the title page.

Please upload a revised file with the contact email added and resubmit. Your submission will return to the moderation queue straight away.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-revise-authors', 'revise', 'Author list does not match the manuscript', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. The authors listed in the submission form do not match the authors on the manuscript, either in who is listed or in their order.

Please correct the author list in the form (or the manuscript, if that is where the error is) so that the two match exactly, then resubmit.

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-revise-title', 'revise', 'Title does not match the manuscript', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. The title in the submission form does not match the title on the manuscript.

Please make the two identical, then resubmit.

Best wishes,
The PsyArXiv moderation team', 2),

('tpl-revise-file', 'revise', 'Incomplete or incorrect file', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. The uploaded file does not appear to be the complete manuscript (for example, it is a cover letter, supplementary material, or is missing pages).

Please replace it with the full manuscript and resubmit.

Best wishes,
The PsyArXiv moderation team', 3),

('tpl-reject-scope', 'reject', 'Outside psychological science', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. PsyArXiv hosts work in the psychological sciences, and we were not able to accept this manuscript because its topic falls outside that scope.

You may find a more suitable home on another preprint server for your discipline. If you believe this decision is mistaken, please reply to this message with a short explanation.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-reject-not-scholarly', 'reject', 'Not a scholarly manuscript', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. PsyArXiv accepts scholarly research manuscripts, such as empirical reports, reviews, theoretical papers, and registered report protocols. This submission does not fit those categories, so we were not able to accept it.

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-reject-no-record', 'reject', 'No author has published in the area', NULL,
'Dear {{authorName}},

Thank you for submitting "{{title}}" to PsyArXiv. Our moderation policy requires that at least one author has a record of scholarly work in psychology or a closely related field. We were not able to find such a record for the authors of this submission, so we cannot accept it at this time.

If an author does have relevant publications, please add them to that author''s ORCID record and submit again.

Best wishes,
The PsyArXiv moderation team', 2),

('tpl-decline-repeat', 'decline', 'Repeated out-of-scope submissions', NULL,
'Dear {{authorName}},

Thank you for your interest in PsyArXiv. "{{title}}" falls outside the scope of PsyArXiv, as have previous submissions from this account. This decision is final and the work cannot be resubmitted.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-decline-duplicate', 'decline', 'Duplicate of an existing preprint', NULL,
'Dear {{authorName}},

"{{title}}" duplicates a preprint that is already on PsyArXiv. To update existing work, please submit a new version of that preprint from your PsyArXiv account rather than a new submission. This submission has been closed.

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-withdraw-tos', 'withdraw', 'Terms of service violation', 'Withdrawn: terms of service violation',
'Dear {{authorName}},

"{{title}}" has been withdrawn from PsyArXiv because it does not comply with our terms of service. The preprint page now shows a short public notice; the specific reason is given here only.

[Explain the specific reason.]

If you believe this is a mistake, please reply to this message.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-withdraw-legal', 'withdraw', 'Legal or ethical concern', 'Withdrawn for legal or ethical reasons',
'Dear {{authorName}},

"{{title}}" has been withdrawn from PsyArXiv following a documented legal or ethical concern. The preprint page now shows a short public notice.

[Explain the concern and any steps the authors can take.]

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-approve-request', 'approve_withdrawal', 'Approved at the authors'' request', 'Withdrawn at the authors'' request',
'Dear {{authorName}},

Your request to withdraw "{{title}}" has been approved. The preprint page now shows a withdrawal notice in its place, and its DOI continues to resolve to that notice, as is standard for preprint servers.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-approve-error', 'approve_withdrawal', 'Approved: posted in error', 'Withdrawn: posted in error',
'Dear {{authorName}},

Your request to withdraw "{{title}}" has been approved, as it was posted in error. The preprint page now shows a withdrawal notice.

Best wishes,
The PsyArXiv moderation team', 1),

('tpl-decline-request-version', 'decline_withdrawal', 'Post a new version instead', NULL,
'Dear {{authorName}},

Thank you for your request to withdraw "{{title}}". PsyArXiv only withdraws accepted preprints for documented legal or ethical reasons, because other researchers may already have cited them.

If the preprint contains errors or has been superseded, you can submit a new version from your PsyArXiv account; it will become the current version, and you can explain the change in it.

If there is a legal or ethical reason for the withdrawal, please reply with the details.

Best wishes,
The PsyArXiv moderation team', 0),

('tpl-decline-request-published', 'decline_withdrawal', 'Published in a journal', NULL,
'Dear {{authorName}},

Thank you for your request to withdraw "{{title}}". Publication in a journal is not a reason to withdraw a preprint: instead, add the journal article''s DOI to the preprint from your PsyArXiv account, and readers will be directed to the published version.

Best wishes,
The PsyArXiv moderation team', 1);
