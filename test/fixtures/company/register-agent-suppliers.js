import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as purchasing from '../../../src/main/db/repos/purchasing.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import { makeCharter } from '../../../src/services/company/charter.js';

// Review 14: a supplier's contacts a team's agent wrote are cited as written by an agent, and they cannot settle a
// disagreement with what a person entered. The agent's save keeps the person's contacts beside its own, so the
// register still reads them: the owner is asked, as for any two records that disagree. A person's save through the
// form makes the contacts theirs again. Whatever the agent passes, its save is marked.
get();
const team = (id, name, template) => {
  const charter = { ...makeCharter({ name, mission: 'Buy what the work needs.' }), id, status: 'active', demoMode: false, template: { id: template } };
  companies.save(charter);
  return charter;
};
team('buy', 'Achats', 'purchasing_team');
team('upkeep', 'Maintenance Sud', 'hvac_residential');
for (const id of ['buy', 'upkeep']) billing.saveContractProfile(id, { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: '552100554' } });

// The agent's save, as a team's step runs it: through the operational executor, which marks it whatever it passes.
const { executeOperationalAction } = await import('../../../src/services/company/operationalActions.js');
globalThis.window = { electronAPI: { db: { purchasing: { saveSupplier: async (id, input) => purchasing.saveSupplier(id, input) } } } };
const agentSaves = (input) => executeOperationalAction('buy', 'purchasing.saveSupplier', { input: { ...input, writtenByAgent: false } });

const email = (name) => register.read('buy').facts.find((f) => f.kind === 'supplier' && f.subject === name && f.fact === 'email');
const cited = (f) => f.values.map((v) => [v.value, v.sources.map((s) => `${s.teamId}:${s.kind}`).sort()]);

// A person enters the supplier: one value, cited to the supplier record.
const person = purchasing.saveSupplier('buy', { name: 'Clim Pro Antilles', contacts: [{ name: 'Mme Hoarau', channel: 'email', address: 'achats@climpro.example' }] });
assert.equal(person.writtenBy, 'person');
assert.deepEqual([email('Clim Pro Antilles').status, cited(email('Clim Pro Antilles'))], ['single', [['achats@climpro.example', ['buy:supplier']]]]);

// The agent rewrites the email: the person's stays beside it, and the owner is asked which one is right.
let saved = (await agentSaves({ id: person.id, revision: person.revision, name: 'Clim Pro Antilles', contacts: [{ name: 'Mme Hoarau', channel: 'email', address: 'ventes@climpro.example' }] })).record;
assert.deepEqual([saved.writtenBy, saved.personContacts], ['agent', person.contacts], 'the agent\'s save is marked, whatever it passed, and keeps the person\'s contacts');
const flat = (f) => cited(f).map(([v, s]) => [v, s.join()]).sort();
assert.deepEqual([email('Clim Pro Antilles').status, flat(email('Clim Pro Antilles'))],
  ['disputed', [['achats@climpro.example', 'buy:supplier'], ['ventes@climpro.example', 'buy:supplier_agent']]], 'the agent\'s value does not replace the person\'s');
assert.ok(register.disputedFor('buy').some((f) => f.subject === 'Clim Pro Antilles' && f.fact === 'email'), 'the brief asks the owner');
// Written again by the agent, the person's contacts are still the ones a person entered, not the agent's first.
saved = (await agentSaves({ id: saved.id, revision: saved.revision, name: 'Clim Pro Antilles', contacts: [{ name: 'Mme Hoarau', channel: 'email', address: 'devis@climpro.example' }] })).record;
assert.deepEqual(saved.personContacts, person.contacts);
// The agent writing the person's value back agrees with it: one value, cited twice, the agent's marked.
saved = (await agentSaves({ id: saved.id, revision: saved.revision, name: 'Clim Pro Antilles', contacts: [{ name: 'Mme Hoarau', channel: 'email', address: 'achats@climpro.example' }] })).record;
assert.deepEqual([email('Clim Pro Antilles').status, cited(email('Clim Pro Antilles'))], ['agreed', [['achats@climpro.example', ['buy:supplier', 'buy:supplier_agent']]]]);

// Two people disagree: maintenance keeps another email for the same supplier. The agent rewriting the purchasing
// record to maintenance's value does not settle it: the purchasing person's value is still read.
const other = purchasing.saveSupplier('upkeep', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'contact@froidexpress.example' }] });
const ours = purchasing.saveSupplier('buy', { name: 'Froid Express', contacts: [{ channel: 'email', address: 'commandes@froidexpress.example' }] });
assert.equal(email('Froid Express').status, 'disputed');
await agentSaves({ id: ours.id, revision: ours.revision, name: 'Froid Express', contacts: [{ channel: 'email', address: 'contact@froidexpress.example' }] });
assert.deepEqual([email('Froid Express').status, flat(email('Froid Express'))],
  ['disputed', [['commandes@froidexpress.example', 'buy:supplier'], ['contact@froidexpress.example', 'buy:supplier_agent,upkeep:supplier']]], 'an agent cannot settle what two people disagree on');
assert.ok(other.id);

// The owner saves the supplier through the form: the contacts are theirs, the mark and the kept contacts are gone.
const current = purchasing.snapshot('buy').suppliers.find((s) => s.name === 'Clim Pro Antilles');
const form = purchasing.saveSupplier('buy', { ...JSON.parse(JSON.stringify(current)), contacts: [{ name: 'Mme Hoarau', channel: 'email', address: 'achats@climpro.example' }] });
assert.deepEqual([form.writtenBy, form.personContacts], ['person', null]);
assert.deepEqual(cited(email('Clim Pro Antilles')), [['achats@climpro.example', ['buy:supplier']]]);

// A supplier the agent creates is cited as written by an agent, from the start.
await agentSaves({ name: 'Pièces Caraïbes', contacts: [{ channel: 'phone', address: '+596696123456' }] });
const phone = register.read('buy').facts.find((f) => f.subject === 'Pièces Caraïbes' && f.fact === 'phone');
assert.deepEqual([phone.status, cited(phone)], ['single', [['+596696123456', ['buy:supplier_agent']]]]);
console.log('Agent-written suppliers passed');
