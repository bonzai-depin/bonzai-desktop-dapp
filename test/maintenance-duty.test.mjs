import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { runFixture } from "./helpers/company-fixture.mjs";

// The team's hours and its on-call periods are what a contract deadline is read against (docs/TEAM_OUTCOMES.md,
// Maintenance). The rule itself is test/duty-hours.test.mjs; this is what is stored, logged and said in the brief.
test("deadlines are read against the hours and on-call periods the owner entered, each a named entry, and the brief says only the exceptions", () =>
  runFixture("test/fixtures/company/maintenance-duty.js", /Maintenance duty passed/));

test("the hours table is added by a migration that changes no existing row, and that migration is final", () => {
  const sql = fs.readFileSync("src/main/db/migrations/0057_gmao_duty_hours.sql", "utf8");
  assert.equal(createHash("sha256").update(sql).digest("hex"), "ffc604189404f4d1029341302b8fb05a255e4f55bd83c18fa875c04bb93e96f7");
  const statements = sql.split("\n").filter((l) => !l.startsWith("--")).join("\n").split(";").map((s) => s.trim()).filter(Boolean);
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^CREATE TABLE gmao_duty_hours \(/);
  assert.match(statements[0], /company_id TEXT PRIMARY KEY REFERENCES companies\(id\) ON DELETE CASCADE/);
});
