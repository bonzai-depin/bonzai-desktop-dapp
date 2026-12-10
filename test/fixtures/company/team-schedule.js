// Standard 5 of docs/TEAM_OUTCOMES.md, "Schedule": each team has one view of its recurring work, what runs,
// the next run, the last run and how it ended (waiting for the owner, done, or failed with its reason), with
// pause and run now. Delivered when every schedule and heartbeat of the team appears, its next run computed by
// code and its last outcome read from records.
import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as schedules from '../../../src/main/db/repos/schedules.js';
import * as automation from '../../../src/main/db/repos/automation.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import { makeCharter } from '../../../src/services/company/charter.js';
import { nextRun } from '../../../src/shared/companySchedule.js';
export {};

const { db } = get();
const roles = { CEO: { companion: 'lead' }, CFO: { companion: 'finance' } };
const charterOf = (id, extra = {}) => ({ ...makeCharter({ name: id, mission: 'Run the back office.', roles }), id, status: 'active', demoMode: false, ...extra });
const team = (id, extra = {}) => { companies.save(charterOf(id, extra)); return id; };
const id = team('schedule-view');
const MIN = 60_000;
const item = (view, key) => view.items.find((i) => `${i.kind}:${i.id}` === key);

// Every schedule and both heartbeat lanes appear, each with what runs and when.
const weekly = schedules.create(id, { title: 'Send the weekly cash report', assigneeRole: 'CFO', cadence: { every: 'week', weekday: 1, at: '09:00' } });
const daily = schedules.create(id, { title: 'Check the bank feed', assigneeRole: 'CFO', cadence: { every: 'day', at: '08:00' }, enabled: false });
let view = schedules.overview(id);
assert.deepEqual(view.items.map((i) => `${i.kind}:${i.id}`), [`schedule:${weekly.id}`, `schedule:${daily.id}`, 'lane:ceo', 'lane:roles'], 'every schedule and heartbeat of the team');
assert.equal(item(view, `schedule:${weekly.id}`).next, weekly.nextRunAt, 'the next run is the one code computed');
assert.equal(weekly.nextRunAt, nextRun(weekly.cadence, weekly.createdAt));
assert.equal(item(view, `schedule:${daily.id}`).next, null, 'a paused schedule has no next run');
assert.deepEqual([item(view, 'lane:ceo').everyMinutes, item(view, 'lane:roles').everyMinutes], [60, 30], 'each lane says how often it runs');
assert.deepEqual([item(view, 'lane:ceo').last, item(view, 'lane:roles').next], [null, null], 'a lane that never ran has no last run, and runs when the app opens');

// The schedule's last run is read from the task it created: queued, then done.
const due = weekly.nextRunAt + 1000;
const [task] = schedules.runDue(id, due).created;
view = schedules.overview(id, due);
assert.deepEqual(item(view, `schedule:${weekly.id}`).last, { at: due, issueId: task.id, outcome: 'queued' });
assert.equal(item(view, `schedule:${weekly.id}`).next, nextRun(weekly.cadence, due), 'the next occurrence after the run');

// Waiting for the owner: the task asks a question.
const waiting = issues.getById(id, task.id);
db.prepare('UPDATE issues SET execution = ? WHERE id = ?').run(JSON.stringify({ version: 1, steps: [], agent: { status: 'waiting_owner', wait: { kind: 'owner', question: 'Which bank account?' } } }), task.id);
assert.deepEqual(item(schedules.overview(id, due), `schedule:${weekly.id}`).last, { at: due, issueId: task.id, outcome: 'waiting_owner', reason: 'Which bank account?' });
db.prepare('UPDATE issues SET execution = ? WHERE id = ?').run(JSON.stringify(waiting.execution ?? null), task.id);

// Failed, with its reason as the record says it.
db.prepare("UPDATE issues SET status = 'blocked', last_error = 'The bank export is missing.' WHERE id = ?").run(task.id);
assert.deepEqual(item(schedules.overview(id, due), `schedule:${weekly.id}`).last, { at: due, issueId: task.id, outcome: 'failed', reason: 'The bank export is missing.' });

// Run now: refused while the previous run is unfinished, then one task; the next run keeps its time.
assert.deepEqual(schedules.runNow(id, weekly.id, due + MIN), { created: null, refused: 'unfinished', issueId: task.id });
db.prepare("UPDATE issues SET status = 'done', last_error = NULL WHERE id = ?").run(task.id);
assert.equal(item(schedules.overview(id, due), `schedule:${weekly.id}`).last.outcome, 'done');
const before = schedules.getById(id, weekly.id).nextRunAt;
const now = schedules.runNow(id, weekly.id, due + 2 * MIN);
assert.equal(now.created.title, 'Send the weekly cash report');
assert.deepEqual([schedules.getById(id, weekly.id).nextRunAt, schedules.getById(id, weekly.id).lastIssueId], [before, now.created.id], 'run now does not move the next run');
assert.ok(audit.all(id).some((e) => e.action === 'schedule.run' && /Run now by the owner/.test(e.note)), 'the owner’s run is in the trail');

// A heartbeat lane's last run is read from its run record: failed with its reason, then done.
const ceo = automation.begin(id, { lane: 'ceo', triggerType: 'scheduled', now: due });
automation.finish(id, ceo.runId, { status: 'failed', error: 'Model server unreachable', nextAt: due + 5 * MIN, now: due + MIN });
view = schedules.overview(id, due + 2 * MIN);
assert.deepEqual(item(view, 'lane:ceo').last, { outcome: 'failed', at: due + MIN, reason: 'Model server unreachable', manual: false });
assert.equal(item(view, 'lane:ceo').next, due + 5 * MIN, 'the retry the run set');
const roleRun = automation.begin(id, { lane: 'roles', triggerType: 'manual', now: due });
automation.finish(id, roleRun.runId, { status: 'completed', nextAt: due + 30 * MIN, now: due + MIN });
assert.deepEqual(item(schedules.overview(id, due + 2 * MIN), 'lane:roles').last, { outcome: 'done', at: due + MIN, reason: '', manual: true });
// Once its time has passed, the next run is the next interval after its last run, computed, never in the past.
assert.equal(item(schedules.overview(id, due + 95 * MIN), 'lane:roles').next, due + MIN + 4 * 30 * MIN);

// The owner pauses one lane: it has no next run, and the team and its other lane go on.
companies.save({ ...companies.getById(id), heartbeat: { ...companies.getById(id).heartbeat, paused: { roles: true } } });
view = schedules.overview(id, due + 2 * MIN);
assert.deepEqual([item(view, 'lane:roles').enabled, item(view, 'lane:roles').next, item(view, 'lane:ceo').enabled], [false, null, true]);

// A paused team runs nothing and shows nothing coming; run now creates nothing.
companies.save({ ...companies.getById(id), status: 'paused' });
view = schedules.overview(id, due + 2 * MIN);
assert.equal(view.active, false);
assert.ok(view.items.every((i) => i.next === null), 'nothing is coming while the team is paused');
assert.deepEqual(schedules.runNow(id, weekly.id), { created: null, refused: 'team_paused' });

// A team that runs one workflow does not plan its own work: it has no planning lane.
const workflow = team('workflow-team', { workspace: { executionWorkflowId: 'skill:report' } });
assert.deepEqual(schedules.overview(workflow).items.map((i) => `${i.kind}:${i.id}`), ['lane:roles']);

// A rehearsal does not run the owner's schedules.
const demo = team('demo-team', { demoMode: true });
schedules.create(demo, { title: 'Rehearsed report', assigneeRole: 'CFO', cadence: { every: 'day', at: '09:00' } });
assert.equal(schedules.overview(demo).items[0].next, null);

console.log('Team schedule passed');
