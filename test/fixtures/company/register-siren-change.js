import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as purchasing from '../../../src/main/db/repos/purchasing.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import { consequencesOf } from '../../../src/main/db/repos/actionConsequences.js';
import { approvalCard } from '../../../src/services/company/approvalCard.js';
import { makeCharter } from '../../../src/services/company/charter.js';
import { requiresOwnerApproval } from '../../../src/services/company/governance.solo.js';
import { taskGrantClass } from '../../../src/shared/taskGrants.js';

// Review 34, MEDIUM 2. Teams that bill as one SIREN read one company register. An agent's contract profile that
// billed as another SIREN split it without the owner: both teams' open questions left the brief, and the card said
// nothing. A second profile carrying another business's SIREN joined two registers, and the team then read that
// business's suppliers. The card now says what the save does to the register, and it is always asked: "Allow for
// this task" never covers it.
const { db } = get();
const team = (id, name, extra = {}) => companies.save({ ...makeCharter({ name, mission: 'Keep the business running.' }), id, status: 'active', demoMode: false, ...extra });
team('buy', 'Achats');
team('upkeep', 'Maintenance Sud');
team('north', 'Atelier Nord');
const SUD = '552100554', NORD = '732829320';
const ours = billing.saveContractProfile('buy', { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: SUD } });
billing.saveContractProfile('upkeep', { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: SUD } });
billing.saveContractProfile('north', { name: 'Conditions', issuer: { name: 'Nord Services SAS', registration: NORD } });
// One open question between the two teams of Sud Services: the supplier's email.
purchasing.saveSupplier('upkeep', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'contact@froidexpress.example' }] });
purchasing.saveSupplier('buy', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'commandes@froidexpress.example' }] });
assert.deepEqual(register.disputedFor('buy').map((f) => `${f.subject} · ${f.fact}`), ['Froid Express · email']);

const profile = (input) => ({ type: 'billing.saveContractProfile', input: { name: 'Conditions', ...input } });

// 1. The agent bills Achats as Nord Services: it leaves Sud Services' register, closing the question asked across it,
// and joins Atelier Nord's.
const moved = profile({ id: ours.id, issuer: { name: 'Nord Services SAS', registration: NORD } });
const change = { from: SUD, to: NORD, joins: ['Atelier Nord'], leaves: ['Maintenance Sud'], closes: 1 };
assert.deepEqual(consequencesOf('buy', moved), { register: change });
const card = approvalCard(moved, { locale: 'en', consequences: consequencesOf('buy', moved) });
assert.deepEqual([card.register, card.forTask, card.once], [change, false, true], 'the card says it, and it is allowed once');
const task = issues.create('buy', { title: 'Mettre à jour les conditions de facturation', description: 'fixture', assigneeRole: 'Billing' });
const queued = approvals.enqueue('buy', { cls: 'billing.saveContractProfile', action: moved, issueId: task.id, stepId: 'step-1' });
assert.deepEqual(approvals.pending('buy').find((p) => p.id === queued.id).consequences, { register: change }, 'the queue carries it to the card');
assert.throws(() => approvals.approve('buy', queued.id, 'task'), /only be allowed once/);

// No standing grant covers it: an agent's profile save always waits for the owner, whatever the team's veto modes,
// and a grant for the task covers none, this one least of all.
assert.equal(requiresOwnerApproval(moved), true);
assert.equal(taskGrantClass(moved), null);
assert.equal(approvals.useTaskGrant('buy', { issueId: task.id, stepId: 'step-2', cls: 'billing.saveContractProfile', action: moved }), null);

// 2. A second profile carrying Sud Services' SIREN joins Atelier Nord to its register: nothing closes, one register joins.
const joined = profile({ issuer: { name: 'Sud Services SAS', registration: SUD } });
assert.deepEqual(consequencesOf('north', joined), { register: { from: null, to: SUD, joins: ['Achats', 'Maintenance Sud'], leaves: [], closes: 0 } });

// 3. Clearing the registration takes Achats out of the register it shares.
assert.deepEqual(consequencesOf('buy', profile({ id: ours.id, issuer: { name: 'Sud Services SAS' } })), { register: { from: SUD, to: null, joins: [], leaves: ['Maintenance Sud'], closes: 1 } });

// 4. The same SIREN written as a SIRET, a save that leaves the issuer out, and a new profile with the SIREN the team
// already bills as change nothing.
assert.equal(consequencesOf('buy', profile({ id: ours.id, issuer: { name: 'Sud Services SAS', registration: `${SUD}00013` } })), null);
assert.equal(consequencesOf('buy', profile({ id: ours.id, cadence: 'monthly' })), null);
assert.equal(consequencesOf('upkeep', profile({ issuer: { name: 'Sud Services SAS', registration: SUD } })), null);

// 5. A SIREN no other team bills as still changes the register this team reads: asked, and said.
const alone = consequencesOf('north', profile({ id: db.prepare("SELECT id FROM company_billing_profiles WHERE company_id = 'north'").get().id, issuer: { name: 'Nord', registration: '404833048' } }));
assert.ok(alone?.register, 'asked');

// The check reads the registers: it changes nothing until the owner allows the save.
assert.deepEqual(register.disputedFor('buy').map((f) => `${f.subject} · ${f.fact}`), ['Froid Express · email']);
console.log('Register SIREN change passed');
