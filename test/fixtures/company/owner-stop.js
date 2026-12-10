import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as automation from '../../../src/main/db/repos/automation.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as goals from '../../../src/main/db/repos/goals.js';
import { manualRoleTick } from '../../../src/services/company/heartbeat.js';
import { beginHarness, interruptHarness } from '../../../src/services/company/harness.js';
import { automationHealth, teamAutomationStatus } from '../../../src/shared/companyAutomation.js';
import { makeCharter } from '../../../src/services/company/charter.js';

// The owner pausing, reconfiguring or deleting a team is the owner's doing, not a failure of the team:
// the run it ends is kept as an event with its reason, the team's own failures are left as they were,
// and a paused team reads "Paused". A failure from before the pause is still said, inside "Paused".
const { db } = get();
globalThis.window = { dispatchEvent() {}, addEventListener() {}, electronAPI: { db: { audit, companies: { get: companies.getById }, issues: { ...issues, get: issues.getById }, goals: { ...goals, get: goals.getById }, automation: { ...automation, state: automation.getState } } } };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
const team = (id) => { const charter = { ...makeCharter({ name: `Team ${id}`, mission: 'Review customer requests.' }), id, status: 'active', demoMode: false }; companies.save(charter); return companies.getById(id); };
const pause = (id) => companies.save({ ...companies.getById(id), status: 'paused' });
const status = (id) => teamAutomationStatus({ charter: companies.getById(id), goals: [{ status: 'active' }], health: automationHealth(automation.getState(id)) });
const lastRun = (id) => automation.recent(id, 1)[0];

// A team that ran well is paused during a run: the run ends as the owner's event, the team is not "to review".
const calm = team('calm');
let run = await beginHarness(calm, { lane: 'roles' });
assert.equal(run.acquired, true);
pause('calm');
// The run notices the pause at its next check, as it would between two steps.
const check = await run.check();
assert.equal(check.ok, false);
assert.deepEqual(run.stopped(), { reason: 'This team is paused.', byOwner: true });
await run.finish({ status: 'failed', error: check.reason });
assert.equal(lastRun('calm').status, 'interrupted');
assert.equal(lastRun('calm').error, null, 'a pause is not recorded as the run\'s error');
assert.equal(lastRun('calm').result.stoppedBy, 'owner');
assert.equal(lastRun('calm').result.stopReason, 'This team is paused.', 'the reason is kept with the run');
assert.equal(automation.getState('calm').lastError, null, 'nor as the team\'s last error');
assert.equal(automation.getState('calm').consecutiveFailures, 0);
assert.equal(automation.getState('calm').schedulerStatus, 'idle', 'nothing is retried');
assert.deepEqual(status('calm'), { level: 'idle', label: 'Paused', detail: 'This team is paused.' });
// Resumed, it reads Ready, not "Needs review".
companies.save({ ...companies.getById('calm'), status: 'active' });
assert.equal(status('calm').label, 'Ready');

// Stopped from the team's controls while it runs (pause or reconfiguration interrupt it): the same event.
const stopped = team('stopped');
run = await beginHarness(stopped, { lane: 'ceo' });
interruptHarness('stopped');
assert.deepEqual(run.stopped(), { reason: 'This team was stopped or reconfigured.', byOwner: true });
await run.finish({ status: 'completed', result: { receipts: [{ id: 'draft-kept' }] } });
assert.equal(lastRun('stopped').status, 'interrupted');
assert.equal(lastRun('stopped').error, null);
assert.equal(lastRun('stopped').result.receipts[0].id, 'draft-kept', 'what the run finished is kept');
assert.equal(automation.getState('stopped').lastError, null);
assert.equal(status('stopped').label, 'Ready');

// A reconfiguration found at a check is the owner's too.
const edited = team('edited');
run = await beginHarness(edited, { lane: 'roles' });
companies.save({ ...companies.getById('edited'), mission: 'Prepare the quarterly accounts instead.', rules: { ...companies.getById('edited').rules, external: 'auto-execute' } });
await run.finish({ status: 'completed' });
assert.equal(lastRun('edited').status, 'interrupted');
assert.equal(lastRun('edited').result.stoppedBy, 'owner');
assert.equal(automation.getState('edited').lastError, null);

// A team whose run failed, then paused: "Paused", with the failure from before the pause said inside it.
const failing = team('failing');
run = await beginHarness(failing, { lane: 'roles' });
await run.finish({ status: 'failed', error: 'Model not loaded' });
assert.equal(automation.getState('failing').lastError, 'Model not loaded');
assert.equal(status('failing').label, 'Needs review', 'while it runs, the failure is said first');
run = await beginHarness(failing, { lane: 'roles' });
pause('failing');
await run.finish({ status: 'failed', error: 'This team is paused.' });
assert.equal(automation.getState('failing').lastError, 'Model not loaded', 'the failure from before the pause stays');
assert.equal(automation.getState('failing').consecutiveFailures, 1, 'the pause adds no failure');
assert.deepEqual(status('failing'), { level: 'warning', label: 'Paused', detail: 'This team is paused. Its last run before the pause needs review.', reviewBeforePause: true });

// A run that loses its lease is a failure of the run, not the owner's doing.
const lost = team('lost');
run = await beginHarness(lost, { lane: 'roles' });
db.prepare('UPDATE company_automation_state SET lease_expires_at = ? WHERE company_id = ?').run(Date.now() + 60000, 'lost');
db.prepare("UPDATE company_automation_state SET lease_owner = 'someone-else' WHERE company_id = ?").run('lost');
assert.equal((await run.check()).ok, false);
assert.equal(run.stopped().byOwner, false);
run.dispose();

// A pause recorded by an earlier version as the team's last error is read past.
const earlier = team('earlier');
run = await beginHarness(earlier, { lane: 'roles' });
await run.finish({ status: 'completed' });
db.prepare('UPDATE company_automation_state SET last_error = ?, updated_at = ? WHERE company_id = ?').run('Team paused before this run finished.', Date.now() + 1000, 'earlier');
assert.equal(status('earlier').label, 'Ready');

// In the feed: a teammate run the owner paused says "stopped" with its reason, once, and no error.
const api = window.electronAPI.db;
const feed = (id) => audit.recent(id, 50).filter((e) => e.kind === 'system');
const ticked = team('ticked');
const begin = api.automation.begin;
api.automation.begin = (id, input) => { const lease = begin(id, input); if (lease.acquired) pause(id); return lease; };
let result = await manualRoleTick(ticked, 'CEO');
assert.equal(result.stopped, true);
assert.deepEqual(feed('ticked').map((e) => [e.status, e.note]), [['stopped', 'This team is paused.']]);
assert.equal(lastRun('ticked').result.stoppedBy, 'owner');
assert.equal(automation.getState('ticked').lastError, null);
// The run's own step fails because of the pause (here a check that throws as the team is paused): still one stop, no error.
const thrown = team('thrown');
const getTeam = api.companies.get;
api.automation.begin = (id, input) => {
  const lease = begin(id, input);
  // The run opens on an active team; the teammate's own check meets the pause as it is being saved.
  let calls = 0;
  if (lease.acquired) api.companies.get = async (key) => { if (++calls === 2) { pause(id); throw new Error('Team record busy'); } return getTeam(key); };
  return lease;
};
result = await manualRoleTick(thrown, 'CEO');
api.companies.get = getTeam; api.automation.begin = begin;
assert.equal(result.stopped, true);
assert.deepEqual(feed('thrown').map((e) => [e.status, e.note]), [['stopped', 'This team is paused.']], 'the error the stop caused is not put before the owner');
assert.equal(automation.getState('thrown').lastError, null);
assert.equal(automation.getState('thrown').consecutiveFailures, 0);

console.log('Owner stop passed');
