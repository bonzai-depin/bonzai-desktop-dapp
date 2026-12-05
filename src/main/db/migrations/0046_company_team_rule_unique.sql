-- One standing instruction of a kind per team, held by the database as well as by the code that
-- saves it: a second enabled row of the same kind cannot be written, whatever writes it. A rule
-- that was removed (enabled = 0) is history and may repeat.
CREATE UNIQUE INDEX company_team_rules_one_kind ON company_team_rules(company_id, rule) WHERE enabled = 1;
