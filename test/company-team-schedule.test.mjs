import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runFixture } from "./helpers/company-fixture.mjs";
import { taskOutcome, runOutcome, laneNext, laneInterval } from "../src/shared/scheduleOutcome.js";
import { featureMessages } from "../src/i18n/features.js";

// Standard 5 of docs/TEAM_OUTCOMES.md, "Schedule": one view of a team's recurring work, its next run in local
// time, its last run and how it ended (waiting for the owner, done, or failed with its reason), with pause and
// run now. Delivered when every schedule and heartbeat of the team appears, its next run computed by code and
// its last outcome read from records.
test("every schedule and heartbeat of a team appears, its next run computed and its last run read from records", () =>
  runFixture("test/fixtures/company/team-schedule.js", /Team schedule passed/));

test("a run's ending is read from what it left, never guessed", () => {
  assert.deepEqual(taskOutcome(null), { outcome: "missing" }, "a deleted task is said as such");
  assert.deepEqual(taskOutcome({ status: "done" }), { outcome: "done" });
  assert.deepEqual(taskOutcome({ status: "in_progress", execution: { steps: [{ status: "waiting_approval" }] } }), { outcome: "waiting_owner", reason: "" }, "an approval waits for the owner");
  assert.deepEqual(taskOutcome({ status: "in_progress", execution: { agent: { status: "waiting_team", wait: { reason: "Billing's answer" } } } }), { outcome: "waiting_team", reason: "Billing's answer" });
  assert.deepEqual(taskOutcome({ status: "in_progress", execution: { steps: [{ status: "failed", error: "Supplier not found." }] } }), { outcome: "failed", reason: "Supplier not found." }, "a failed step gives its reason");
  assert.deepEqual(taskOutcome({ status: "open" }), { outcome: "queued" });
  assert.deepEqual(runOutcome({ status: "interrupted", error: "App stopped before the run completed", startedAt: 1, finishedAt: 2, triggerType: "scheduled" }),
    { outcome: "stopped", at: 2, reason: "App stopped before the run completed", manual: false }, "a quit is a stop, not a failure");
  assert.equal(runOutcome(null), null);
});

test("a lane's next run is computed by code, and none while paused", () => {
  const interval = laneInterval({ heartbeat: { roleMin: 30 } }, "roles");
  assert.equal(interval, 30 * 60_000);
  assert.equal(laneInterval({}, "ceo"), 60 * 60_000, "the heartbeat's own default");
  assert.equal(laneNext({ active: true, lastAt: 0, nextAt: 5000, intervalMs: interval, now: 1000 }), 5000);
  assert.equal(laneNext({ active: true, lastAt: 1000, nextAt: 2000, intervalMs: 1000, now: 3500 }), 4000, "never a time already past");
  assert.equal(laneNext({ active: true, paused: true, lastAt: 1000, nextAt: 9000, intervalMs: 1000, now: 3500 }), null);
  assert.equal(laneNext({ active: false, lastAt: 1000, nextAt: 9000, intervalMs: 1000, now: 3500 }), null);
});

test("a paused lane's timer passes, and the owner's run now still runs it", () => {
  const heartbeat = fs.readFileSync("src/services/company/heartbeat.js", "utf8");
  assert.match(heartbeat, /if \(triggerType !== "manual" && charter\.heartbeat\?\.paused\?\.\[lane\]\) return \{ skipped: true, reason: "lane_paused" \};/);
  const view = fs.readFileSync("src/components/company/CompanyPlanning.vue", "utf8");
  assert.match(view, /schedulesSvc\.overview\(props\.charter\.id\)/, "the view reads the overview");
  assert.match(view, /companyStore\.setLanePaused\(props\.charter\.id, item\.id, !enabled\)/);
  assert.match(view, /companyStore\.tickCompanyNow\(props\.charter\.id\)/);
});

test("the schedule reads in every language", () => {
  const keys = ["laneCeo", "laneCeoWhat", "laneRoles", "laneRolesWhat", "heartbeat", "nextLabel", "lastLabel", "neverRun", "noNextPaused", "noNextTeamPaused", "noNextSoon", "runNow", "runningNow",
    "outcomeDone", "outcomeWaitingOwner", "outcomeWaitingTeam", "outcomeFailed", "outcomeCancelled", "outcomeRunning", "outcomeQueued", "outcomeStopped", "outcomeMissing", "openTask", "refusedUnfinished", "refusedTeamPaused", "scheduleTip", "autoRunLabel", "runNowTip", "openTaskTip"];
  const view = fs.readFileSync("src/components/company/CompanyPlanning.vue", "utf8");
  for (const key of keys) {
    for (const locale of ["en", "zh", "ko", "ja", "es", "fr", "ru"]) assert.ok(featureMessages[locale].companyPlan[key], `${locale}: ${key}`);
    assert.ok(view.includes(key) || view.includes(key[0].toUpperCase() + key.slice(1)), `the view says ${key}`);
  }
});
