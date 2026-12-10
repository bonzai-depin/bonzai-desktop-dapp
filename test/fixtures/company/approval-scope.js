import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';

// "Allow for this task" saves the owner from approving the same internal, reversible work again and again inside
// one task. It must never become a standing yes: it holds for that task, that role and that kind of action only,
// and a payment, a message, a publication, a deletion or anything that leaves the device is asked every time.
const { db } = get();
globalThis.window = { dispatchEvent() {}, addEventListener() {}, electronAPI: { db: { audit, approvals } } };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };

const charter = { ...makeCharter({ name: 'Cabinet', mission: 'Keep the case files.' }), id: 'scope', status: 'active', demoMode: false };
// Every class waits for the owner, so each gate below would queue without a grant.
charter.rules = { ...(charter.rules || {}), vetoMode: new Proxy({}, { get: () => VETO_MODES.APPROVE }) };
companies.save(charter);
const task = issues.create('scope', { title: 'Mettre à jour les dossiers', description: 'fixture', assigneeRole: 'Paralegal' });
const other = issues.create('scope', { title: 'Autre tâche', description: 'fixture', assigneeRole: 'Paralegal' });
const save = (n) => ({ type: 'casework.saveRecord', recordId: `case-${n}`, input: { title: `Dossier ${n}` } });
const gate = (action, issueId, stepId, role = 'Paralegal') => gov.gateAction('scope', charter, action, { role, companion: 'c-1', issueId, stepId });

// The first save waits; the owner allows it for this task.
const first = await gate(save(1), task.id, 's1');
assert.ok(first.queued, 'the first save waits for the owner');
assert.ok(await gov.approve('scope', first.queued, 'task'));
assert.equal(db.prepare('SELECT scope FROM pending_approvals WHERE id = ?').get(first.queued).scope, 'task');

// The same task's next save of the same role runs without asking, and its run is recorded with the grant it used.
const second = await gate(save(2), task.id, 's2');
assert.equal(second.pass, true, 'a later save of the same task runs on the grant');
const run = db.prepare('SELECT * FROM pending_approvals WHERE id = ?').get(second.grant);
assert.deepEqual([run.status, run.scope, run.grant_id, run.step_id], ['approved', 'task', first.queued, 's2']);
assert.equal(gov.consumeOwnerApproval('scope', second.grant, JSON.parse(run.action)), false, 'the grant authorises the very action gated, not a copy of it');
// The same step gated again (a resume after a restart) reuses its recorded run instead of asking again.
assert.equal((await gate(save(2), task.id, 's2')).grant, second.grant);

// Not another task, not another role, not another kind of action.
assert.ok((await gate(save(3), other.id, 's1')).queued, 'another task asks again');
assert.ok((await gate(save(4), task.id, 's3', 'Coordinator')).queued, 'another role asks again');
assert.ok((await gate({ type: 'casework.saveSiteAlias', recordId: 'site-1', input: { alias: 'Entrepôt nord' } }, task.id, 's4')).queued, 'another kind of action asks again');

// A payment, a message, a publication or a deletion is never allowed for a task, and never runs on a grant.
for (const [n, action] of [{ type: 'paySupplier', amount: 40 }, { type: 'records.sendMessage', recordId: 'm-1' }, { type: 'publishContent', text: 'x' }, { type: 'crm.deleteContact', params: { id: 'p-1' } }, { type: 'billing.chorusAction', recordId: 'inv-1', input: { operation: 'submit' } }].entries()) {
  const waiting = await gate(action, task.id, `once-${n}`);
  assert.ok(waiting.queued, `${action.type} waits`);
  await assert.rejects(gov.approve('scope', waiting.queued, 'task'), /only be allowed once/, `${action.type} cannot be allowed for the task`);
  assert.equal(db.prepare('SELECT status FROM pending_approvals WHERE id = ?').get(waiting.queued).status, 'pending', 'a refused scope leaves it waiting');
}
// Allowed once, the next one of the same kind still asks.
const pay = await gate({ type: 'paySupplier', amount: 40 }, task.id, 'pay-1');
assert.ok(await gov.approve('scope', pay.queued));
assert.equal(db.prepare('SELECT scope FROM pending_approvals WHERE id = ?').get(pay.queued).scope, 'once');
assert.ok((await gate({ type: 'paySupplier', amount: 40 }, task.id, 'pay-2')).queued, 'the next payment asks again');

// The repository holds the same line on its own: an approval with no task cannot be allowed for a task.
const loose = approvals.enqueue('scope', { cls: 'casework.saveRecord', action: save(9), role: 'Paralegal' });
assert.throws(() => approvals.approve('scope', loose.id, 'task'), /Only an action of a task/);
// And an approval a team made before 0047 reads as allowed once.
assert.equal(approvals.useTaskGrant('scope', { issueId: other.id, stepId: 'x', action: save(5), role: 'Paralegal' }), null);

console.log('Approval scope passed');
