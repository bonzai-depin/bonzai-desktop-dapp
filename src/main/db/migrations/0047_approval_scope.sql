-- How the owner allowed a waiting action: once, or for the rest of its task. A run that a task grant let
-- through names the approval that granted it, so the trail shows who allowed each run. Both columns are
-- nullable additions: no existing row can make this fail.
ALTER TABLE pending_approvals ADD COLUMN scope TEXT;
ALTER TABLE pending_approvals ADD COLUMN grant_id TEXT;
