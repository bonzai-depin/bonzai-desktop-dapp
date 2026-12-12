import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as purchasing from '../../../src/main/db/repos/purchasing.js';
import * as gmao from '../../../src/main/db/repos/gmao.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import { consequencesOf, onFileOf } from '../../../src/main/db/repos/actionConsequences.js';
import { approvalCard } from '../../../src/services/company/approvalCard.js';
import { carried } from '../../../src/shared/registerGuard.js';
import { makeCharter } from '../../../src/services/company/charter.js';

// Review 32: a disagreement belongs to the records that disagree, not to the name they share. Two teams of one business
// keep different emails for one supplier, and the owner is asked which is right. Before, an agent renaming its team's
// record, or re-saving a customer with the other team's value, made the question go away without the owner, and the
// agent's write was cited as a person's record. Now every agent write is cited as an agent's, the name a person gave
// stays with the values the person entered, and a record renamed or saved again by anyone stays in the question until
// the records it was asked between agree. The owner's card says which disputed fact an agent's save touches.
const { db } = get();
const team = (id, name, template) => {
  const charter = { ...makeCharter({ name, mission: 'Keep the business running.' }), id, status: 'active', demoMode: false, template: { id: template } };
  companies.save(charter);
  return charter;
};
team('buy', 'Achats', 'purchasing_team');
team('upkeep', 'Maintenance Sud', 'hvac_residential');
for (const id of ['buy', 'upkeep']) billing.saveContractProfile(id, { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: '552100554' } });

// The agent's saves, as a team's step runs them: through the operational executor, which marks them whatever they pass.
const { executeOperationalAction } = await import('../../../src/services/company/operationalActions.js');
globalThis.window = { electronAPI: { db: {
  purchasing: { saveSupplier: async (id, input) => purchasing.saveSupplier(id, input) },
  companyBilling: { saveCustomer: async (id, input) => billing.saveCustomer(id, input) },
} } };
const agent = async (teamId, type, input) => (await executeOperationalAction(teamId, type, { input: { ...input, writtenByAgent: false } })).record;

const fact = (teamId, kind, subject, name) => register.read(teamId).facts.find((f) => f.kind === kind && f.subject === subject && f.fact === name);
const cited = (f) => (f ? [f.status, f.values.map((v) => [v.value, v.sources.map((s) => `${s.teamId}:${s.kind}`).sort().join()]).sort()] : null);
const asked = (teamId) => register.disputedFor(teamId).map((f) => `${f.subject} · ${f.fact}`).sort();

// 1. The agent renames the disputed supplier and writes a new email: the question stays under the name both people
// gave, between their two values, and the agent's name and email are cited as the agent's.
purchasing.saveSupplier('upkeep', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'contact@froidexpress.example' }] });
const ours = purchasing.saveSupplier('buy', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'commandes@froidexpress.example' }] });
const question = [['commandes@froidexpress.example', 'buy:supplier'], ['contact@froidexpress.example', 'upkeep:supplier']];
assert.deepEqual(cited(fact('buy', 'supplier', 'Froid Express', 'email')), ['disputed', question]);
// The owner's card names the disputed fact the save touches, and saving it is allowed only once.
const rename = { type: 'purchasing.saveSupplier', recordId: ours.id, input: { id: ours.id, revision: ours.revision, name: 'Froid Express Caraïbes', contacts: [{ channel: 'email', address: 'achats@froidexpress-caraibes.example' }] } };
assert.deepEqual(consequencesOf('buy', rename), { disputes: [{ subject: 'Froid Express', fact: 'email' }] });
const card = approvalCard(rename, { locale: 'en', consequences: consequencesOf('buy', rename) });
assert.deepEqual([card.disputes, card.forTask, card.once], [[{ subject: 'Froid Express', fact: 'email' }], false, true]);
const task = issues.create('buy', { title: 'Tenir les fournisseurs à jour', description: 'fixture', assigneeRole: 'Buyer' });
const queued = approvals.enqueue('buy', { cls: 'purchasing.saveSupplier', action: rename, issueId: task.id, stepId: 'step-1' });
assert.deepEqual(approvals.pending('buy').find((p) => p.id === queued.id).consequences, { disputes: [{ subject: 'Froid Express', fact: 'email' }] }, 'the queue carries it to the card');
assert.throws(() => approvals.approve('buy', queued.id, 'task'), /only be allowed once/);
// Review 63, D3. The queue also carries the name the supplier is filed under: the card says which record the save
// rewrites by that name, not by its id and not by the name the save would give it.
assert.deepEqual(approvals.pending('buy').find((p) => p.id === queued.id).onFile, [{ id: ours.id, name: 'Froid Express' }]);
assert.deepEqual(approvalCard(rename, { locale: 'fr', onFile: approvals.pending('buy').find((p) => p.id === queued.id).onFile }).args.filter((a) => a.label === 'Enregistrement').map((a) => a.value), ['Froid Express']);
// Another team's record of the same id is not read, a record that does not exist names nothing, and naming a record
// is no consequence: it leaves the way an action may be allowed as it was.
assert.equal(onFileOf('upkeep', rename), null);
assert.equal(onFileOf('buy', { type: 'purchasing.saveSupplier', recordId: 'none', input: { id: 'none', name: 'Inconnu' } }), null);
assert.equal(onFileOf('buy', { type: 'gmao.saveSupplier', recordId: ours.id }), null);
// A save of a record no question holds is not flagged.
const plain = purchasing.saveSupplier('buy', { name: 'Pièces Caraïbes', contacts: [{ channel: 'phone', address: '+596696123456' }] });
assert.equal(consequencesOf('buy', { type: 'purchasing.saveSupplier', recordId: plain.id, input: { id: plain.id, name: 'Pièces Caraïbes' } }), null);
// The rename carries no disputed value: the gate lets it reach the card, and the question is still asked after it.
assert.equal(carried(rename, register.guarded({ companyId: 'buy' })), null);
const renamed = await agent('buy', 'purchasing.saveSupplier', rename.input);
assert.deepEqual([renamed.writtenBy, renamed.personName, renamed.personContacts], ['agent', 'Froid Express', ours.contacts], 'the name a person gave is kept with the contacts');
assert.deepEqual(cited(fact('buy', 'supplier', 'Froid Express', 'email')), ['disputed', question], 'the rename does not settle it');
assert.deepEqual(cited(fact('buy', 'supplier', 'Froid Express Caraïbes', 'email')), ['single', [['achats@froidexpress-caraibes.example', 'buy:supplier_agent']]]);
assert.deepEqual(asked('buy'), ['Froid Express · email'], 'the brief still asks the owner');

// 2. The agent re-saves a customer with the other team's email: cited as an agent's, beside the person's value.
const theirs = billing.saveCustomer('upkeep', { name: 'ACME', email: 'compta@acme.example' });
const mine = billing.saveCustomer('buy', { name: 'ACME', email: 'factures@acme.example', address: '1 rue des Lilas, 97200 Fort-de-France' });
gmao.saveSite('buy', { name: 'Siège', clientId: mine.id, address: '1 rue des Lilas, 97200 Fort-de-France' });
gmao.saveSite('upkeep', { name: 'Siège', clientId: theirs.id, address: '9 avenue Foch, 97232 Le Lamentin' });
const customerQuestion = [['compta@acme.example', 'upkeep:client'], ['factures@acme.example', 'buy:client']];
assert.deepEqual(cited(fact('buy', 'customer', 'ACME', 'email')), ['disputed', customerQuestion]);
const resave = { type: 'billing.saveCustomer', input: { ...mine, email: 'compta@acme.example' } };
assert.deepEqual(consequencesOf('buy', resave)?.disputes, [{ subject: 'ACME', fact: 'email' }]);
let saved = await agent('buy', 'billing.saveCustomer', resave.input);
assert.equal(saved.writtenBy, 'agent', 'whatever the agent passed');
assert.deepEqual(cited(fact('buy', 'customer', 'ACME', 'email')),
  ['disputed', [['compta@acme.example', 'buy:client_agent,upkeep:client'], ['factures@acme.example', 'buy:client']]], 'an agent cannot settle what two people disagree on');
// Renamed and deactivated by the agent, the customer's person values and its site stay under the name the person gave.
saved = await agent('buy', 'billing.saveCustomer', { ...saved, name: 'ACME Antilles', active: false });
assert.deepEqual(JSON.parse(saved.personValues).email, 'factures@acme.example', 'kept from the person, not from the agent\'s first save');
assert.deepEqual(cited(fact('buy', 'customer', 'ACME', 'email')), ['disputed', customerQuestion]);
assert.equal(fact('buy', 'customer', 'ACME Antilles', 'email'), undefined, 'a customer the agent deactivated says nothing as the agent\'s');
assert.equal(fact('buy', 'site', 'Siège (ACME)', 'address').status, 'disputed', 'a site does not move because an agent renamed its customer');
// The owner saves the customer through the form: the values are the owner's again.
saved = billing.saveCustomer('buy', { ...saved, name: 'ACME', email: 'factures@acme.example', active: true });
assert.deepEqual([saved.writtenBy, saved.personValues], [null, null]);
assert.deepEqual(cited(fact('buy', 'customer', 'ACME', 'email')), ['disputed', customerQuestion]);

// 3. A person renames their record: the question is about the records, so it stays where it was asked, and an action
// that carries the renamed record's value still waits.
billing.saveCustomer('buy', { ...saved, name: 'ACME Industries' });
assert.deepEqual(cited(fact('buy', 'customer', 'ACME', 'email')), ['disputed', customerQuestion]);
assert.equal(fact('buy', 'site', 'Siège (ACME)', 'address').status, 'disputed', 'its site, now named after the new name, stays in the question too');
assert.deepEqual(asked('buy'), ['ACME · email', 'Froid Express · email', 'Siège (ACME) · address']);
assert.equal(carried({ type: 'billing.sendInvoice', input: { to: 'factures@acme.example' } }, register.guarded({ companyId: 'buy' }))?.subject, 'ACME');
// The owner answers; the records saved again unchanged keep the answer.
const answer = register.answer('buy', { key: fact('buy', 'customer', 'ACME', 'email').key, value: 'compta@acme.example', answeredBy: 'Mme Pujar' });
assert.equal(answer.status, 'answered');
billing.saveCustomer('buy', { ...saved, name: 'ACME Industries', phone: '+596596000000' });
assert.equal(fact('buy', 'customer', 'ACME', 'email').status, 'answered', 'a save that keeps the values keeps the answer');
// The records agree again: the question is over, and nothing is kept for it.
billing.saveCustomer('buy', { ...saved, name: 'ACME Industries', email: 'compta@acme.example' });
assert.equal(fact('buy', 'customer', 'ACME', 'email').status, 'single');
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM company_register_disputes WHERE subject_key='acme' AND fact='email'").get().n, 0);
// The other record goes: the question about the site is over too, and the site stands under its own name alone.
db.prepare('UPDATE gmao_sites SET active=0 WHERE client_id=?').run(theirs.id);
assert.equal(fact('buy', 'site', 'Siège (ACME)', 'address'), undefined);
assert.equal(fact('buy', 'site', 'Siège (ACME Industries)', 'address').status, 'single');
assert.deepEqual(asked('buy'), ['Froid Express · email']);
console.log('Register identity passed');
