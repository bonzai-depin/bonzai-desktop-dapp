-- Review 25: a group of proposals read from documents is dismissed with one reason, kept with each of its rows. Its
-- own column: `result` lists what a row created. Additive, empty on rows decided before.
ALTER TABLE company_intake_actions ADD COLUMN reason TEXT;
