import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as portability from '../../../src/main/db/repos/companyPortability.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';

// "Allow for this task" spares the owner approving the same internal, reversible work again and again. Given for one
// order, one outcome or one signature, it let the next order, a paid invoice reported to another team, or another
// person's signature go through unasked. Only kinds of work on an explicit list can be allowed for a task, and only
// for the same class of arguments; money, signatures, orders, approvals of requests and moves into a final state are
// asked every time. The main process holds that line on its own, and a restored copy earns every grant again.
const { db } = get();
globalThis.window = { dispatchEvent() {}, addEventListener() {}, electronAPI: { db: { audit, approvals } } };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };

const charter = { ...makeCharter({ name: 'Atelier', mission: 'Keep the work orders.' }), id: 'grants', status: 'active', demoMode: false };
charter.rules = { ...(charter.rules || {}), vetoMode: new Proxy({}, { get: () => VETO_MODES.APPROVE }) };
companies.save(charter);
const task = issues.create('grants', { title: 'Suivre les interventions', description: 'fixture', assigneeRole: 'Dispatcher' });
let step = 0;
const gate = (action, { company = 'grants', issueId = task.id, role = 'Dispatcher' } = {}) =>
  gov.gateAction(company, { ...charter, id: company }, action, { role, companion: 'c-1', issueId, stepId: `s${++step}` });
const status = (id) => db.prepare('SELECT status, scope FROM pending_approvals WHERE id = ?').get(id);

// 1. The reviewer's pairs: the first one waits and cannot be allowed for the task, in the renderer or in main, so the
//    second one waits too.
const pairs = [
  [{ type: 'purchasing.issueOrder', recordId: 'r1', input: {} }, { type: 'purchasing.issueOrder', recordId: 'r2', input: {} }],
  [{ type: 'team.reportOutcome', params: { conversationId: 'conv-1', outcome: 'quote_prepared' } }, { type: 'team.reportOutcome', params: { conversationId: 'conv-1', outcome: 'invoice_paid', amountCents: 990000 } }],
  [{ type: 'maintenance.signIntervention', recordId: 'i-1', input: { signerRole: 'technician' } }, { type: 'maintenance.signIntervention', recordId: 'i-1', input: { signerRole: 'contract_manager' } }],
  [{ type: 'gmao.updateQuote', quoteId: 'q-1', status: 'draft' }, { type: 'gmao.updateQuote', quoteId: 'q-1', status: 'accepted' }],
];
const never = ['purchasing.approveRequest', 'purchasing.preparePayment', 'purchasing.recordPayment', 'billing.recordPayment', 'grants.reconcilePayment', 'paySupplier']
  .map((type) => ({ type, recordId: 'x-1', input: { amountCents: 4000 } }));
for (const [first, second] of [...pairs, ...never.map((action) => [action, action])]) {
  const waiting = await gate(first);
  assert.ok(waiting.queued, `${first.type} waits for the owner`);
  await assert.rejects(gov.approve('grants', waiting.queued, 'task'), /only be allowed once/, `${first.type} cannot be allowed for the task`);
  assert.throws(() => approvals.approve('grants', waiting.queued, 'task'), /only be allowed once/, `main refuses ${first.type} for the task`);
  assert.deepEqual(status(waiting.queued), { status: 'pending', scope: null }, 'a refused scope leaves it waiting');
  assert.ok(await gov.approve('grants', waiting.queued), 'allowed once, it goes');
  assert.ok((await gate(second)).queued, `the next ${second.type} asks again`);
}

// 2. A work order allowed "acknowledged" for the task: the next acknowledgement runs on the grant, but neither
//    another working state nor a completion does, and a completion can never be allowed for the task.
// The work order engine reads a move's own fields (gmao.js executeLocalAction): that is where the action carries them.
const ack = (id) => ({ type: 'gmao.transitionWorkOrder', workOrderId: id, status: 'acknowledged' });
const first = await gate(ack('wo-1'));
assert.ok(await gov.approve('grants', first.queued, 'task'));
assert.equal(status(first.queued).scope, 'task');
assert.equal((await gate(ack('wo-2'))).pass, true, 'the same move on another order of the task runs on the grant');
assert.ok((await gate({ type: 'gmao.transitionWorkOrder', workOrderId: 'wo-1', status: 'en_route' })).queued, 'another working state asks');
const done = await gate({ type: 'gmao.transitionWorkOrder', workOrderId: 'wo-1', status: 'completed' });
assert.ok(done.queued, 'a completion asks');
await assert.rejects(gov.approve('grants', done.queued, 'task'), /only be allowed once/);
assert.ok((await gate({ type: 'gmao.transitionWorkOrder', workOrderId: 'wo-3', status: 'acknowledged', serviceAcceptance: true })).queued, 'a customer acceptance riding on an allowed move asks');
// A record's kind is its class: a visit allowed for the task does not allow a signature record.
const visit = await gate({ type: 'casework.saveRecord', input: { kind: 'visit', workOrderId: 'wo-1' } });
assert.ok(await gov.approve('grants', visit.queued, 'task'));
assert.equal((await gate({ type: 'casework.saveRecord', input: { kind: 'visit', workOrderId: 'wo-2' } })).pass, true);
assert.ok((await gate({ type: 'casework.saveRecord', input: { kind: 'signature', workOrderId: 'wo-2' } })).queued, 'a signature record asks');
assert.ok((await gate({ type: 'casework.saveRecord', input: { kind: 'equipment', workOrderId: 'wo-2' } })).queued, 'another kind of record asks');
// The record engines read the input: the allowed class written beside it does not carry another kind past the grant.
const bypass = { type: 'casework.saveRecord', kind: 'visit', input: { kind: 'signature', workOrderId: 'wo-2' } };
assert.ok((await gate(bypass)).queued, 'a visit written beside a signature asks');
assert.equal(approvals.useTaskGrant('grants', { issueId: task.id, stepId: `use-${++step}`, action: bypass, role: 'Dispatcher' }), null, 'main runs no signature on a visit grant');
// A sale allowed at "proposal" for the task: an acceptance in its input, with "proposal" written beside it, asks too.
const proposal = await gate({ type: 'sales.saveRecord', input: { type: 'opportunity', stage: 'proposal', title: 'Devis clim', amountCents: 120000 } });
assert.ok(await gov.approve('grants', proposal.queued, 'task'));
assert.equal((await gate({ type: 'sales.saveRecord', input: { type: 'opportunity', stage: 'proposal', title: 'Devis chaudière', amountCents: 90000 } })).pass, true);
const accepted = { type: 'sales.saveRecord', stage: 'proposal', input: { type: 'opportunity', stage: 'accepted', evidenceReference: 'Bon pour accord', title: 'Devis clim', amountCents: 120000 } };
assert.ok((await gate(accepted)).queued, 'an acceptance under a proposal asks');
assert.equal(approvals.useTaskGrant('grants', { issueId: task.id, stepId: `use-${++step}`, action: accepted, role: 'Dispatcher' }), null, 'main runs no acceptance on a proposal grant');
// A committing state or flag asks wherever it is carried, in any language of the interface.
for (const action of [
  { type: 'casework.saveRecord', input: { kind: 'visit', lines: [{ status: 'payée' }] } },
  { type: 'casework.saveRecord', input: { kind: 'visit', data: { report: { confirmed: true } } } },
  { type: 'sales.saveRecord', input: { type: 'opportunity', stage: 'proposal', data: { stage: 'gagnée' } } },
  { type: 'gmao.transitionWorkOrder', workOrderId: 'wo-4', status: '完了' },
]) assert.ok((await gate(action)).queued, `${JSON.stringify(action).slice(0, 80)} asks`);

// Bank and payee details are asked every time, wherever they are carried: a changed bank detail or supplier address
// is how invoice fraud lands. A new supplier allowed for the task does not allow one with an IBAN, an edit of an
// existing supplier (its save rewrites its contacts), or a record noting a new RIB.
const supplier = (input) => ({ type: 'purchasing.saveSupplier', input: { name: 'Froid Service', region: 'local', ...input } });
const newSupplier = await gate(supplier({}));
assert.ok(await gov.approve('grants', newSupplier.queued, 'task'));
assert.equal((await gate(supplier({ name: 'Clim Pro' }))).pass, true, 'another new supplier runs on the grant');
for (const action of [
  supplier({ bankDetails: { beneficiary: 'Froid Service', iban: 'FR7630006000011234567890189' } }),
  supplier({ id: 'sup-1', contacts: [{ channel: 'email', address: 'factures@froid-service.example' }] }),
  supplier({ notes: 'Nouveau RIB : FR76 3000 6000 0112 3456 7890 189' }),
  supplier({ invoiceEmail: 'compta@froid-service.example' }),
  supplier({ notes: 'Virement sur fr76 3000 6000 0112 3456 7890 189' }),
  { type: 'casework.saveRecord', input: { kind: 'visit', workOrderId: 'wo-2', data: { payee: { iban: 'FR7630006000011234567890189' } } } },
]) {
  const waiting = await gate(action);
  assert.ok(waiting.queued, `${JSON.stringify(action.input).slice(0, 60)} asks`);
  await assert.rejects(gov.approve('grants', waiting.queued, 'task'), /only be allowed once/);
  assert.throws(() => approvals.approve('grants', waiting.queued, 'task'), /only be allowed once/, 'main refuses it for the task');
}

// 3. Main holds the line by itself: a grant written straight into the table for an order or a completion is never
//    used, whatever the renderer asks.
const forge = (action) => db.prepare(`INSERT INTO pending_approvals (id, company_id, issue_id, step_id, cls, action, role, requested_by, requested_at, decided_at, status, scope, grant_id)
  VALUES (?, 'grants', ?, ?, ?, ?, 'Dispatcher', NULL, 1, 1, 'approved', 'task', NULL)`).run(`forged-${++step}`, task.id, `forged-${step}`, action.type, JSON.stringify(action));
for (const action of [{ type: 'purchasing.issueOrder', recordId: 'r9', input: {} }, { type: 'gmao.transitionWorkOrder', workOrderId: 'wo-9', status: 'completed' }, { type: 'paySupplier', amount: 40 }]) {
  forge(action);
  assert.equal(approvals.useTaskGrant('grants', { issueId: task.id, stepId: `use-${++step}`, action, role: 'Dispatcher' }), null, `main never runs ${action.type} on a grant`);
}

// 4. A restored copy earns every grant again: the grant is kept in its trail, revoked, and the copy's task asks.
const restored = portability.importBundle(JSON.parse(JSON.stringify(portability.exportBundle('grants'))));
const copied = db.prepare("SELECT scope, status FROM pending_approvals WHERE company_id = ? AND grant_id IS NULL AND status = 'approved' AND scope IN ('task', 'revoked')").all(restored.id);
assert.ok(copied.length >= 2, 'the grants travel as history');
assert.ok(copied.every((row) => row.scope === 'revoked'), 'and arrive revoked');
const copyTask = db.prepare('SELECT id FROM issues WHERE company_id = ? AND title = ?').get(restored.id, task.title);
assert.ok((await gate(ack('wo-7'), { company: restored.id, issueId: copyTask.id })).queued, 'the copy asks again');
assert.equal((await gate(ack('wo-8'))).pass, true, 'the original keeps its grant');

console.log('Task grant allowlist passed');
