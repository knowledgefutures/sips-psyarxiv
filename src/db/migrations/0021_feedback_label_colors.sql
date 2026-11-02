-- Label colours move off the status palette (amber, sky, emerald, red) so a label never looks
-- like a status.
UPDATE `feedback_labels` SET `color` = CASE `color`
	WHEN 'blue' THEN 'indigo'
	WHEN 'green' THEN 'teal'
	WHEN 'amber' THEN 'orange'
	WHEN 'red' THEN 'rose'
	ELSE `color`
END;
