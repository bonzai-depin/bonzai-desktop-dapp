import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as purchasing from '../../../src/main/db/repos/purchasing.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import { consequencesOf, registerOf } from '../../../src/main/db/repos/actionConsequences.js';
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

// 6. Review 37, item 6. The card read the profile from the action's own record, which the save never reads: with no
// id in the input the save makes a second profile beside the team's, so Achats bills as both SIRENs. It joins Atelier
// Nord and leaves nobody. The card said it left Maintenance Sud and closed a question, when the team only joined.
const beside = { ...profile({ issuer: { name: 'Nord Services SAS', registration: NORD } }), recordId: ours.id };
assert.deepEqual(consequencesOf('buy', beside), { register: { from: null, to: NORD, joins: ['Atelier Nord'], leaves: [], closes: 0 } });
assert.equal(billing.savedProfileId(beside.input), null, 'the save makes a new profile');
assert.equal(billing.savedProfileId(moved.input), ours.id);
// The same reading tells whether the save writes a record that holds a disputed value. The two teams' terms disagree
// on their cadence: a save of Achats' profile is told so, and a save that makes a new profile holds no such value,
// whatever record its action names.
db.exec('SAVEPOINT disputed_term');
try {
  billing.saveContractProfile('buy', { id: ours.id, name: 'Conditions', cadence: 'monthly' });
  billing.saveContractProfile('upkeep', { id: db.prepare("SELECT id FROM company_billing_profiles WHERE company_id = 'upkeep'").get().id, name: 'Conditions', cadence: 'semiannual' });
  register.refresh();
  assert.deepEqual(consequencesOf('buy', profile({ id: ours.id, cadence: 'monthly' })), { disputes: [{ subject: 'Conditions', fact: 'cadence' }] });
  assert.equal(consequencesOf('buy', { ...profile({ cadence: 'monthly' }), recordId: ours.id }), null, 'a new profile holds no disputed value');
} finally {
  db.exec('ROLLBACK TO disputed_term');
  db.exec('RELEASE disputed_term');
  register.refresh();
}

// What the card says is what the save does. Each save is carried out as its engine does it (the input alone), the
// registers are read before and after, and the save is taken back.
const names = { buy: 'Achats', upkeep: 'Maintenance Sud', north: 'Atelier Nord' };
const open = (id) => register.read(id).facts.filter((f) => f.status === 'disputed').map((f) => f.key);
function done(companyId, action) {
  db.exec('SAVEPOINT said_is_done');
  try {
    const before = register.read(companyId).members.map((m) => m.name), asked = open(companyId);
    billing.saveContractProfile(companyId, JSON.parse(JSON.stringify(action.input)));
    const after = register.read(companyId).members.map((m) => m.name), still = new Set(Object.keys(names).flatMap(open));
    return { joins: after.filter((n) => !before.includes(n)).sort(), leaves: before.filter((n) => !after.includes(n)).sort(), closes: asked.filter((key) => !still.has(key)).length };
  } finally {
    db.exec('ROLLBACK TO said_is_done');
    db.exec('RELEASE said_is_done');
    // The register keeps what it last read: taken back, the records are read afresh.
    register.refresh();
  }
}
const cleared = profile({ id: ours.id, issuer: { name: 'Sud Services SAS' } });
for (const [companyId, action] of [['buy', moved], ['buy', beside], ['buy', cleared], ['north', joined], ['upkeep', profile({ issuer: { name: 'Nord Services SAS', registration: NORD } })]]) {
  const said = consequencesOf(companyId, action)?.register || { joins: [], leaves: [], closes: 0 };
  assert.deepEqual({ joins: [...said.joins].sort(), leaves: [...said.leaves].sort(), closes: said.closes }, done(companyId, action), `${companyId}: ${JSON.stringify(action)}`);
}

// 7. Review 37, item 8. A French VAT number names the SIREN it carries when its key holds: "FR96552100554" is Sud
// Services, as its SIREN and its SIRET are. It was read as no SIREN, which took the team out of its register.
const asVat = (registration) => profile({ id: ours.id, issuer: { name: 'Sud Services SAS', registration } });
for (const same of ['FR96552100554', 'fr 96 552 100 554', 'FR96 552.100.554']) assert.equal(consequencesOf('buy', asVat(same)), null, same);
assert.deepEqual(consequencesOf('north', profile({ issuer: { name: 'Sud Services SAS', registration: 'FR 96 552 100 554' } })).register,
  { from: null, to: SUD, joins: ['Achats', 'Maintenance Sud'], leaves: [], closes: 0 });
// A key that does not match its SIREN names no business: one of the two was mistyped. The card says what that does.
assert.deepEqual(consequencesOf('buy', asVat('FR40552100554')), { register: { from: SUD, to: null, joins: [], leaves: ['Maintenance Sud'], closes: 1 } });

// 8. Review 37, item 7. The owner's own form asks the same reading before it saves (db:team:brief registerChange):
// the profile as stored, with the number the owner typed. What it is told is what its save then does, a number that
// names the same business has nothing to confirm, and asking writes nothing.
const stored = billing.snapshot('buy').profiles.find((p) => p.id === ours.id);
const typed = (registration) => ({ type: 'billing.saveContractProfile', input: { ...JSON.parse(JSON.stringify(stored)), issuer: { ...stored.issuer, registration } } });
const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
for (const registration of [NORD, '', '404833048', SUD, '55210055400013', 'FR96552100554']) {
  const before = writes(), told = registerOf('buy', typed(registration));
  assert.equal(writes(), before, `${registration}: asking writes nothing`);
  const said = told || { joins: [], leaves: [], closes: 0 };
  assert.deepEqual({ joins: [...said.joins].sort(), leaves: [...said.leaves].sort(), closes: said.closes }, done('buy', typed(registration)), `the form's reading for "${registration}"`);
}
for (const same of [SUD, '55210055400013', 'FR96552100554']) assert.equal(registerOf('buy', typed(same)), null, `${same}: the same business`);
assert.deepEqual(registerOf('buy', typed(NORD)), change, 'the form is told what the card says');

// The check reads the registers: it changes nothing until the owner allows the save.
assert.deepEqual(register.disputedFor('buy').map((f) => `${f.subject} · ${f.fact}`), ['Froid Express · email']);
console.log('Register SIREN change passed');
