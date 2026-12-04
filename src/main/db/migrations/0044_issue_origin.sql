-- What a task filed from an imported document is about, as data: the invoice or job, the client,
-- the file, sheet and line it came from, and the line's own values. The owner's card is written
-- from it in their language, a second import recognises the same subject, and the values stay
-- with the task when the file is deleted. The description keeps the words meant for the agent.
ALTER TABLE issues ADD COLUMN origin TEXT;
