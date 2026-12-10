import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as gmao from '../../../src/main/db/repos/gmao.js';
import * as ops from '../../../src/main/db/repos/gmaoOperations.js';
import * as sales from '../../../src/main/db/repos/companySales.js';
import * as dossiers from '../../../src/main/db/repos/teamDossiers.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as gmaoActions from '../../../src/main/db/repos/gmaoActions.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';
import { approvalCard, maintenanceProposalCard } from '../../../src/services/company/approvalCard.js';
import { taskGrantClass } from '../../../src/shared/taskGrants.js';

// Two kinds of work look internal and are not. A sale linked to another team's request writes its proposal, with
// the amount, on that team's dossier; a work order move on a contract whose status messages are approved in advance
// emails the client at once. The owner reads that on the card, and neither runs on "Allow for this task": a grant
// given for the same move elsewhere does not cover it, and main refuses to give one.
const { db } = get();
globalThis.window = { dispatchEvent() {}, addEventListener() {}, electronAPI: { db: { audit, approvals } } };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };

const charters = {};
const team = (id, roles, extra = {}) => {
  const charter = { ...makeCharter({ name: id, mission: id }), id, name: id, status: 'active', demoMode: false,
    roles: Object.fromEntries(roles.map((r) => [r, { companion: `${id}-${r}`, companionName: r }])), ...extra };
  companies.save(charter);
  charters[id] = { ...charter, rules: { ...(charter.rules || {}), vetoMode: new Proxy({}, { get: () => VETO_MODES.APPROVE }) } };
};
team('maintenance', ['CEO', 'Dispatcher'], { workspace: { profile: 'hvac', channels: [{ key: 'gmao', view: 'gmao' }] } });
team('sales', ['CEO', 'BusinessDevelopment']);
let step = 0;
const tasks = {
  maintenance: issues.create('maintenance', { title: 'Suivre les interventions', description: 'fixture', assigneeRole: 'Dispatcher' }),
  sales: issues.create('sales', { title: 'Chiffrer les demandes', description: 'fixture', assigneeRole: 'BusinessDevelopment' }),
};
const roleOf = { maintenance: 'Dispatcher', sales: 'BusinessDevelopment' };
const gate = (company, action) =>
  gov.gateAction(company, charters[company], action, { role: roleOf[company], companion: 'c-1', issueId: tasks[company].id, stepId: `s${++step}` });
const useGrant = (company, action) => approvals.useTaskGrant(company, { issueId: tasks[company].id, stepId: `use-${++step}`, action, role: roleOf[company] });
const waiting = (company, id) => approvals.pending(company).find((row) => row.id === id);

// ── A work order on a contract that emails its client each scheduled visit ──
const acme = ops.saveClient('maintenance', { name: 'ACME', email: 'contact@acme.example' });
const zeta = ops.saveClient('maintenance', { name: 'ZETA', email: 'contact@zeta.example' });
const contract = ops.saveServiceContract('maintenance', { clientId: acme.id, name: 'Contrat ACME', vatRate: 20 });
db.prepare('UPDATE gmao_service_contracts SET settings=? WHERE id=?').run(JSON.stringify({ statusMail: { auto: true, channels: ['email'], events: ['scheduled'], sender: 'sav@example.test', approvedBy: 'R. Martin', approvedAt: 1 } }), contract.id);
const north = gmao.saveSite('maintenance', { name: 'SITE NORD', trigram: 'NRD', clientId: acme.id, serviceContractId: contract.id });
const south = gmao.saveSite('maintenance', { name: 'SITE SUD', trigram: 'SUD', clientId: zeta.id });
const mailed = gmao.createWorkOrder('maintenance', { siteId: north.id, title: 'Panne clim', clientOiNumber: 'OI_000100004' });
const quiet = gmao.createWorkOrder('maintenance', { siteId: south.id, title: 'Contrôle' });
const quiet2 = gmao.createWorkOrder('maintenance', { siteId: south.id, title: 'Contrôle 2' });
const ack = (order, extra = {}) => ({ type: 'gmao.transitionWorkOrder', workOrderId: order.id, status: 'acknowledged', ...extra });

// The same move on an order with no such contract is allowed for the task, and runs on that grant afterwards.
const plain = await gate('maintenance', ack(quiet));
assert.equal(waiting('maintenance', plain.queued).consequences, undefined, 'a quiet order only moves');
assert.ok(await gov.approve('maintenance', plain.queued, 'task'));
assert.equal((await gate('maintenance', ack(quiet2))).pass, true, 'a quiet order runs on the grant');
// On the contract's order, the card names the client the status goes to, and the move is asked every time.
assert.notEqual(taskGrantClass(ack(mailed)), null, 'its arguments alone are the allowed class');
const emailing = await gate('maintenance', ack(mailed));
assert.ok(emailing.queued, 'the move that emails the client asks, whatever the grant');
assert.equal(useGrant('maintenance', ack(mailed)), null, 'main runs no client message on a grant');
const row = waiting('maintenance', emailing.queued);
assert.deepEqual(row.consequences, { emails: { client: 'ACME', channels: ['email'], status: 'acknowledged' } });
const card = approvalCard(row.action, { locale: 'fr', consequences: row.consequences, inTask: true });
assert.match(card.effect, /ACME/, 'the card names who receives the status');
assert.deepEqual([card.forTask, card.once, card.undo, card.leaves?.to, card.act], [false, true, 'no', 'ACME', 'send']);
await assert.rejects(gov.approve('maintenance', emailing.queued, 'task'), /only be allowed once/);
assert.throws(() => approvals.approve('maintenance', emailing.queued, 'task'), /only be allowed once/, 'main refuses it for the task');
// A move the contract does not announce, or one that holds the client message back, only moves the order.
assert.equal(approvals.pending('maintenance').find((r) => r.action.status === 'en_route'), undefined);
const unannounced = await gate('maintenance', { type: 'gmao.transitionWorkOrder', workOrderId: mailed.id, status: 'en_route' });
assert.equal(waiting('maintenance', unannounced.queued).consequences, undefined, 'a moment the contract does not announce sends nothing');
assert.equal((await gate('maintenance', ack(mailed, { notifyCustomer: false }))).pass, true, 'held back, it runs on the grant');
// Planning a visit moves the order to "assigned" through the same engine, which never holds the message back: on the
// contract's order it is the scheduled-visit mail, whatever the action is called.
const plan = (order) => ({ type: 'field.prepareWorkOrder', workOrderId: order.id, humanId: 'tech-1', scheduledAt: Date.UTC(2026, 11, 14, 8), brief: 'Contrôle clim' });
const quietPlan = await gate('maintenance', plan(quiet));
assert.equal(waiting('maintenance', quietPlan.queued).consequences, undefined, 'a quiet order is only planned');
assert.ok(await gov.approve('maintenance', quietPlan.queued, 'task'));
assert.equal((await gate('maintenance', plan(quiet2))).pass, true, 'a quiet order is planned on the grant');
const mailedPlan = await gate('maintenance', plan(mailed));
assert.ok(mailedPlan.queued, 'planning the contract\'s order asks, whatever the grant');
assert.equal(useGrant('maintenance', plan(mailed)), null, 'main plans no client message on a grant');
assert.deepEqual(waiting('maintenance', mailedPlan.queued).consequences, { emails: { client: 'ACME', channels: ['email'], status: 'assigned' } });
const planCard = approvalCard(plan(mailed), { locale: 'en', consequences: waiting('maintenance', mailedPlan.queued).consequences, inTask: true });
assert.match(planCard.effect, /“Scheduled”.*sends ACME this status at once/, planCard.effect);
await assert.rejects(gov.approve('maintenance', mailedPlan.queued, 'task'), /only be allowed once/);
assert.throws(() => approvals.approve('maintenance', mailedPlan.queued, 'task'), /only be allowed once/);
// What the engine queues is what the card said: the scheduled-visit message for ACME, waiting for the standing approval.
const before = db.prepare("SELECT COUNT(*) AS n FROM gmao_customer_notifications WHERE work_order_id = ?").get(mailed.id).n;
gmao.transitionWorkOrder('maintenance', mailed.id, 'assigned', { assigneeHuman: 'tech-1', actorRole: 'Dispatcher' });
const queuedMail = db.prepare("SELECT notification_type FROM gmao_customer_notifications WHERE work_order_id = ? ORDER BY created_at DESC").all(mailed.id);
assert.equal(queuedMail.length, before + 1);
assert.match(queuedMail[0].notification_type, /^assigned-/, 'the engine of field.prepareWorkOrder queues the scheduled-visit message');

// ── A sale opened from the maintenance team's request ──
const request = dossiers.requestDossier('maintenance', { workOrderId: mailed.id, purpose: 'quote', targetTeamId: 'sales' });
const opened = dossiers.acceptDossier('sales', { conversationId: request.id, confirmed: true });
const linked = sales.snapshot('sales').records.find((r) => r.id === opened.id);
assert.equal(linked.teamRequest.conversationId, request.id);
const own = sales.saveRecord('sales', { type: 'opportunity', stage: 'enquiry', title: 'Entretien annuel', customer: 'ZETA', scope: 'Contrat' });
const propose = (record, title) => ({ type: 'sales.saveRecord', input: { id: record.id, revision: record.revision, type: 'opportunity', stage: 'proposal', title, customer: record.customer, scope: record.scope || 'Devis', amountCents: 120000 } });
// The team's own sale moved to proposal is allowed for the task.
const ownProposal = await gate('sales', propose(own, 'Entretien annuel'));
assert.equal(waiting('sales', ownProposal.queued).consequences, undefined);
assert.ok(await gov.approve('sales', ownProposal.queued, 'task'));
// The linked one writes the proposal and its amount on maintenance's dossier: the card says so and it asks each time.
const action = propose(linked, 'Remplacement clim');
assert.notEqual(taskGrantClass(action), null, 'its arguments alone are the allowed class');
const linkedProposal = await gate('sales', action);
assert.ok(linkedProposal.queued, 'a proposal on another team\'s request asks, whatever the grant');
assert.equal(useGrant('sales', action), null, 'main writes on no other team\'s dossier on a grant');
const linkedRow = waiting('sales', linkedProposal.queued);
assert.deepEqual(linkedRow.consequences, { writesTo: { teamId: 'maintenance', name: 'maintenance' } });
const linkedCard = approvalCard(linkedRow.action, { locale: 'en', consequences: linkedRow.consequences, inTask: true });
assert.match(linkedCard.effect, /maintenance’s dossier/);
assert.doesNotMatch(linkedCard.effect, /Nothing leaves it\./);
assert.deepEqual([linkedCard.forTask, linkedCard.undo], [false, 'no']);
await assert.rejects(gov.approve('sales', linkedProposal.queued, 'task'), /only be allowed once/);
assert.throws(() => approvals.approve('sales', linkedProposal.queued, 'task'), /only be allowed once/);
// A stage it does not report is the team's own business.
assert.equal(waiting('sales', (await gate('sales', { ...action, input: { ...action.input, stage: 'qualified' } })).queued).consequences, undefined);

// ── Review 13, the standard paths: a denial carries its reason, and an incomplete action is never allowed ──
// What an action cannot run without (shared/actionFacts.js) is read in main: the waiting row names it, approving it is
// refused once and for a task, and a grant never runs it. A refund naming no charge would refund nothing the owner saw.
const refund = approvals.enqueue('sales', { cls: 'stripe.refund', action: { type: 'stripe.refund', amountCents: 1200, currency: 'EUR' }, role: 'CEO' });
// Review 25: Stripe's executor sends `amount` (in units, as the manifest asks): a refund written in amountCents has no
// amount it would send, and is incomplete too.
assert.deepEqual(waiting('sales', refund.id).missing, ['charge', 'amount']);
assert.throws(() => approvals.approve('sales', refund.id), /lacks what it cannot run without/);
assert.equal(waiting('sales', refund.id).status, 'pending', 'it still waits');
for (const [action, missing] of [
  [{ type: 'email.send', to: 'client@example.test', subject: 'Devis' }, ['text']],
  [{ type: 'slack.postMessage', text: 'Bonjour' }, ['recipient']],
  [{ type: 'stripe.chargeOnFile', amount: 9, currency: 'EUR' }, ['customer']],
  [{ type: 'stripe.chargeOnFile', customerId: 'cus_1', amountCents: 900, currency: 'EUR' }, ['amount']],
]) assert.deepEqual(waiting('sales', approvals.enqueue('sales', { cls: action.type, action, role: 'CEO' }).id).missing, missing, action.type);
// Review 28: QuickBooks is sent the payload, so its TotalAmt is the amount; an amount beside it alone is none.
// Review 30: main assumes no currency. A ledger payment that names none waits, its currency missing, whatever its team
// counts in: its body would carry none. The gate prepares it in its team's ledger currency, in the action itself, says so
// on the trail, and that action can be allowed.
const bill = (companyId) => approvals.enqueue('sales', { cls: 'qbo.payBill', action: { type: 'qbo.payBill', companyId, payload: { TotalAmt: 50 } }, role: 'CEO' });
assert.deepEqual(waiting('sales', bill('nowhere').id).missing, ['currency']);
assert.deepEqual(waiting('sales', approvals.enqueue('sales', { cls: 'qbo.payBill', action: { type: 'qbo.payBill', amount: 50, currency: 'EUR' }, role: 'CEO' }).id).missing, ['amount']);
db.prepare('UPDATE companies SET charter=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(db.prepare('SELECT charter FROM companies WHERE id=?').get('sales').charter), rules: { currency: 'EUR' } }), 'sales');
assert.deepEqual(waiting('sales', bill('sales').id).missing, ['currency'], 'main assumes none, whatever the team counts in');
charters.sales.rules.currency = 'CHF';
const paying = { type: 'qbo.payBill', companyId: 'sales', payload: { TotalAmt: 50, VendorRef: { value: '7' } } };
const gated = await gate('sales', paying);
const prepared = waiting('sales', gated.queued);
assert.deepEqual([prepared.action.currency, prepared.action.currencyFrom, prepared.missing], ['CHF', 'ledger', undefined], 'prepared in its team\'s francs, it can be allowed');
assert.match(approvalCard(prepared.action, { locale: 'en' }).args.find((a) => a.label === 'Amount').value, /^CHF\s50\.00$/u);
assert.ok(audit.all('sales').some((e) => e.action === 'qbo.payBill' && e.status === 'prepared' && /currency CHF taken from the team's ledger/.test(e.note || '')), 'the trail says where its currency came from');
// The same refund naming its charge is allowed once.
const named = approvals.enqueue('sales', { cls: 'stripe.refund', action: { type: 'stripe.refund', chargeId: 'ch_1', amount: 12, currency: 'EUR' }, role: 'CEO' });
assert.equal(approvals.approve('sales', named.id).chargeId, 'ch_1');
// Review 25: two amounts that disagree are refused in main too, whichever one the card showed.
const twice = approvals.enqueue('sales', { cls: 'stripe.refund', action: { type: 'stripe.refund', chargeId: 'ch_2', amount: 5000, amountCents: 1000, currency: 'EUR' }, role: 'CEO' });
assert.deepEqual(waiting('sales', twice.id).missing, ['amounts']);
assert.throws(() => approvals.approve('sales', twice.id), /lacks what it cannot run without/);
// A grant covers the kind of work, never an action that names no work order to act on.
assert.equal(useGrant('maintenance', { ...plan(quiet2), workOrderId: undefined }), null, 'an action naming no work order never runs on a grant');
assert.ok(useGrant('maintenance', plan(quiet2)), 'the same work naming its order still runs on the grant');
// A denial is recorded with the owner's reason, whatever screen it came from; without one it is refused and still waits.
assert.throws(() => approvals.reject('sales', refund.id, '   '), /Give the reason for this denial/);
assert.equal(waiting('sales', refund.id).status, 'pending');
assert.equal(approvals.reject('sales', refund.id, ' Pas de remboursement sans la charge. ').rejectReason, 'Pas de remboursement sans la charge.');

// A message a maintenance instruction prepared says on its card whether approving it sends it at once: main reads the
// contract's standing approval for that moment. The announce of a visit is a "scheduled" message; ACME's contract
// sends those, not acknowledgements, and an offer of further work always waits for a person.
const note = (kind, order) => ({ kind, draft: 'Bonjour', workOrderId: order.id });
assert.deepEqual(gmaoActions.mailsAtOnce('maintenance', note('announce', mailed)), { client: 'ACME', channels: ['email'] });
for (const [kind, order] of [['acknowledge', mailed], ['followup_offer', mailed], ['announce', quiet]]) assert.equal(gmaoActions.mailsAtOnce('maintenance', note(kind, order)), null, `${kind} on ${order.title}`);
assert.equal(gmaoActions.mailsAtOnce('maintenance', { kind: 'slot', draft: null, workOrderId: mailed.id }), null, 'a slot sends nothing');
const announceCard = maintenanceProposalCard({ ...note('announce', mailed), grounded: true, mails: gmaoActions.mailsAtOnce('maintenance', note('announce', mailed)) }, { locale: 'en' });
assert.match(announceCard.effect, /ACME’s contract sends it at once/);
assert.deepEqual([announceCard.leaves, announceCard.act, announceCard.undo], [{ to: 'ACME' }, 'send', 'no']);
assert.match(maintenanceProposalCard({ ...note('acknowledge', mailed), grounded: true, mails: null }, { locale: 'en' }).effect, /Nothing is sent: it waits there for you/);

console.log('Grant consequences passed');
