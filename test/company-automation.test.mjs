import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runFixture } from "./helpers/company-fixture.mjs";
import { companyScreenMessages } from "../src/i18n/screen-company.js";
import { companyWorkspaceMessages } from "../src/i18n/companyWorkspaceMessages.js";
import {
  automationHealth,
  allowsAutonomousPlanning,
  hasSomethingToPlan,
  automationPolicy,
  intentSimilarity,
  isDuplicateIntent,
  isAutonomousWorkflowTask,
  retryDelayMs,
  teamAutomationStatus,
} from "../src/shared/companyAutomation.js";

test('workflow teams wait for explicit production requests instead of inventing business work', () => {
  assert.equal(allowsAutonomousPlanning({ workspace: { executionWorkflowId: 'meditation-forge-v1.0.0' } }), false);
  assert.equal(allowsAutonomousPlanning({ workspace: { executionWorkflowId: 'custom-imported-workflow' }, demoMode: true }), false);
  assert.equal(allowsAutonomousPlanning({ workspace: { channels: [{ view: 'gmao' }] } }), true);
  assert.equal(allowsAutonomousPlanning({}), true);
});
test('earlier autonomous workflow plans are distinct from owner-directed tasks, even when they use the same workflow', () => {
  const charter = { workspace: { executionWorkflowId: 'meditation-forge-v1.0.0' } };
  const task = { createdBy: 'ceo', goalId: 'readiness', execution: { steps: [{ action: { type: 'runWorkflow', workflowId: 'meditation-forge-v1.0.0' } }] } };
  assert.equal(isAutonomousWorkflowTask(charter, task, { createdBy: 'ceo' }), true);
  assert.equal(isAutonomousWorkflowTask(charter, { ...task, goalId: null }), true);
  assert.equal(isAutonomousWorkflowTask(charter, task, { createdBy: 'user' }), false);
  assert.equal(isAutonomousWorkflowTask(charter, { ...task, createdBy: 'user' }, { createdBy: 'ceo' }), false);
  assert.equal(isAutonomousWorkflowTask(charter, task), false, 'unknown goal ownership must not block owner work');
  assert.equal(isAutonomousWorkflowTask({}, task, { createdBy: 'ceo' }), false);
});

test("automation policy bounds unsafe values", () => {
  const policy = automationPolicy({ automation: {
    maxActiveGoals: 0, maxOpenIssues: 5000, maxAttempts: 99,
    retryBaseMs: 10, retryMaxMs: 99_999_999,
  } });
  assert.equal(policy.maxActiveGoals, 1);
  assert.equal(policy.maxOpenIssues, 1000);
  assert.equal(policy.maxAttempts, 10);
  assert.equal(policy.retryBaseMs, 1000);
  assert.equal(policy.retryMaxMs, 24 * 60 * 60_000);
});

test("retry policy uses capped exponential backoff", () => {
  const policy = { retryBaseMs: 1000, retryMaxMs: 5000 };
  assert.equal(retryDelayMs(1, policy), 1000);
  assert.equal(retryDelayMs(3, policy), 4000);
  assert.equal(retryDelayMs(8, policy), 5000);
  assert.ok(retryDelayMs(2, policy, "company-a") >= 1700);
  assert.ok(retryDelayMs(2, policy, "company-a") <= 2300);
});

test("CEO intent deduplication is accent and word-order tolerant", () => {
  assert.ok(intentSimilarity("Planifier la maintenance préventive", "Maintenance preventive planifier") > 0.7);
  assert.equal(isDuplicateIntent("Préparer le rapport hebdomadaire", ["Rapport hebdomadaire à préparer"]), true);
  assert.equal(isDuplicateIntent("Relancer les factures impayées", ["Planifier la maintenance préventive"]), false);
});

test("automation health surfaces running and degraded states", () => {
  const now = 1_000_000;
  assert.equal(automationHealth({ leaseExpiresAt: now + 1, activeLane: "roles" }, now).level, "running");
  assert.equal(automationHealth({ consecutiveFailures: 3, lastError: "offline" }, now).level, "error");
  assert.equal(automationHealth({ consecutiveFailures: 0, lastSuccessAt: now - 1, updatedAt: now - 1 }, now).level, "healthy");
});

test("every theme keeps selected controls and tertiary text readable", () => {
  const css = ["src/assets/tokens.css", "src/assets/themes.css"]
    .map((file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"))
    .join("\n");
  const root = parseVars(css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] || "");
  const themes = [["default", {}], ...[...css.matchAll(/\[data-theme="([^"]+)"\]\s*\{([\s\S]*?)\}/g)]
    .map((match) => [match[1], parseVars(match[2])])];

  for (const [name, overrides] of themes) {
    const vars = { ...root, ...overrides };
    const selectedBg = resolveVar(vars["--bz-control-selected-bg"], vars);
    const selectedFg = resolveVar(vars["--bz-control-selected-fg"], vars);
    const panel = resolveVar(vars["--bz-panel"], vars);
    const low = resolveVar(vars["--bz-fg-low"], vars);
    const accentText = resolveVar(vars["--bz-purple-100"], vars);
    assert.ok(contrast(selectedBg, selectedFg) >= 4.5, `${name}: selected control contrast`);
    assert.ok(contrast(panel, low) >= 4.5, `${name}: tertiary text contrast`);
    assert.ok(contrast(panel, accentText) >= 4.5, `${name}: accent text contrast`);
  }
});

function parseVars(block) {
  return Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
    .map((match) => [match[1], match[2].trim()]));
}

function resolveVar(value, vars, depth = 0) {
  if (depth > 12) return value;
  const match = /^var\((--[\w-]+)\)$/.exec(value || "");
  return match ? resolveVar(vars[match[1]], vars, depth + 1) : value;
}

function contrast(left, right) {
  const a = luminance(left);
  const b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function luminance(hex) {
  const value = hex.replace("#", "");
  const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

test('a team its owner has asked nothing plans nothing by itself', () => {
  // A team minutes old has a mission and no goal: the mission is not an order to invent work.
  assert.equal(hasSomethingToPlan({ charter: {}, triggerType: 'scheduled', goals: 0, tasks: 0 }), false);
  assert.equal(hasSomethingToPlan({ charter: {}, triggerType: 'scheduled', goals: 1, tasks: 0 }), true);
  assert.equal(hasSomethingToPlan({ charter: {}, triggerType: 'scheduled', goals: 0, tasks: 2 }), true);
  // The owner pressing "plan now" is an order, and a demonstration plans to show what planning is.
  assert.equal(hasSomethingToPlan({ charter: {}, triggerType: 'manual', goals: 0, tasks: 0 }), true);
  assert.equal(hasSomethingToPlan({ charter: { demoMode: true }, triggerType: 'scheduled', goals: 0, tasks: 0 }), true);
});

test('a cancelled or reached goal and finished work ask nothing more of a team', () => {
  const scheduled = (goals, tasks) => hasSomethingToPlan({ charter: {}, triggerType: 'scheduled', goals, tasks });
  assert.equal(scheduled([{ status: 'cancelled' }], []), false, 'a team whose only goal was cancelled is not planned from its mission');
  assert.equal(scheduled([{ status: 'completed' }], [{ status: 'done' }, { status: 'cancelled' }]), false);
  assert.equal(scheduled([{ status: 'active' }], []), true);
  assert.equal(scheduled([], [{ status: 'blocked' }]), true, 'a task still open is something to plan around');
  assert.equal(scheduled([], [{ status: 'open' }]), true);
});

test('a team that keeps failing says so before it says it was asked nothing, and a sales or purchasing team is never "asked nothing"', () => {
  const active = (roles = { CEO: { companion: 'a' } }) => ({ status: 'active', roles });
  const failing = automationHealth({ consecutiveFailures: 3, lastError: 'Model not loaded' });
  const review = automationHealth({ lastError: 'Timed out', updatedAt: 2, lastSuccessAt: 1 });
  const running = automationHealth({ leaseExpiresAt: Date.now() + 60000, activeLane: 'ceo' });
  const healthy = automationHealth({ lastSuccessAt: 1, updatedAt: 1 });
  // Asked nothing, and its runs fail: the failure is what the owner must see.
  assert.deepEqual(teamAutomationStatus({ charter: active(), health: failing }), failing);
  assert.equal(teamAutomationStatus({ charter: active(), health: review }).label, 'Needs review');
  assert.equal(teamAutomationStatus({ charter: active(), health: running }).label, 'Running');
  assert.equal(teamAutomationStatus({ charter: active(), health: healthy }).detail, 'Nothing asked yet: give the team a goal or a task.');
  assert.equal(teamAutomationStatus({ charter: active(), health: healthy, goals: [{ status: 'active' }] }).detail, 'Waiting for the next task');
  // Sales and purchasing review their records on every pass: asked nothing, they still run, and say how the last run went.
  for (const role of ['PurchasingManager', 'BusinessDevelopment']) {
    assert.equal(teamAutomationStatus({ charter: active({ [role]: { companion: 'a' } }), health: healthy }).detail, 'Waiting for the next task', role);
    assert.equal(teamAutomationStatus({ charter: active({ [role]: { companion: 'a' } }) }).detail, 'No run recorded yet', role);
  }
  // A runtime error comes first. A paused team reads "Paused": the pause is the owner's, and a failure from
  // before it is said inside "Paused", never in its place.
  assert.equal(teamAutomationStatus({ charter: active(), health: healthy, runtimeError: 'IPC closed' }).detail, 'IPC closed');
  assert.equal(teamAutomationStatus({ charter: { status: 'paused' }, health: healthy }).label, 'Paused');
  for (const health of [failing, review]) {
    assert.deepEqual(teamAutomationStatus({ charter: { status: 'paused' }, health }), { level: 'warning', label: 'Paused', detail: 'This team is paused. Its last run before the pause needs review.', reviewBeforePause: true });
  }
  // The status says so in the owner's language, from the catalog, not the legacy bridge.
  for (const [locale, words] of Object.entries(companyScreenMessages)) {
    assert.ok(words.companyScreen.pausedRunNeedsReview, locale);
    if (locale !== 'en') assert.notEqual(words.companyScreen.pausedRunNeedsReview, companyScreenMessages.en.companyScreen.pausedRunNeedsReview, locale);
  }
  assert.equal(Object.values(companyWorkspaceMessages).some((words) => Object.hasOwn(words, 'This team is paused. Its last run before the pause needs review.')), false);
  // An owner's stop recorded by an earlier version as the last error is not a run to review.
  for (const lastError of ['Team paused before this run finished.', 'This team was stopped or reconfigured.', 'Team configuration changed. Review the remaining task steps before continuing.']) {
    assert.equal(automationHealth({ lastError, updatedAt: 2, lastSuccessAt: 1 }).label, 'Ready', lastError);
  }
});

test("a pause, a stop or a reconfiguration by the owner ends a run as an event, and a paused team reads Paused", () =>
  runFixture("test/fixtures/company/owner-stop.js", /Owner stop passed/));
