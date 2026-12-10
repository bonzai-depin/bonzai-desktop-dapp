import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as gmaoOps from '../../../src/main/db/repos/gmaoOperations.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import * as teamBrief from '../../../src/main/db/repos/teamBrief.js';
import * as gmaoBrief from '../../../src/main/db/repos/gmaoBrief.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';
import { registerContext, registerBlock } from '../../../src/services/company/companyRegister.js';

// The teams of one business work from the same facts. A customer's address changed in one team's record reaches
// every other team of that business, in its next prompt and screen, with its source and date. Two records that disagree are both kept: the
// owner is asked once, and no action carries either value until they choose. A newer record wins nothing by
// being newer. A records team's facts never leave the device unless that team's providers switch is on.
const { db } = get();
const METHODS = {
  registerPrompt: (id, o) => register.promptLines(id, o || {}),
  registerGuarded: (id) => register.guarded({ companyId: id }),
};
globalThis.window = { dispatchEvent() {}, addEventListener() {}, electronAPI: { db: { audit, approvals, team: { brief: async (id, method, input) => METHODS[method](id, input) } } } };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };

const team = (id, name, template, extra = {}) => {
  const charter = { ...makeCharter({ name, mission: 'Serve customers.' }), id, status: 'active', demoMode: false, template: { id: template }, ...extra };
  charter.rules = { ...(charter.rules || {}), vetoMode: new Proxy({}, { get: () => VETO_MODES.AUTO }) };
  companies.save(charter);
  return charter;
};
const maintenance = team('upkeep', 'Maintenance Sud', 'hvac_residential');
const sales = team('sales', 'Ventes', 'sales_team');
const studio = team('studio', 'Studio', 'podcast-studio-v1.0.0');
team('demo', 'Démo', 'sales_team', { demoRun: true });
// Maintenance and sales bill as one business: the same SIREN issues their invoices. The studio is the owner's too:
// they join its register from the register view.
for (const id of ['upkeep', 'sales']) billing.saveContractProfile(id, { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: id === 'upkeep' ? '552 100 554 00025' : '552100554' } });
assert.deepEqual(register.read('sales').members.map((m) => [m.id, m.siren]), [['sales', '552100554'], ['upkeep', '552100554']], 'one SIREN, one register');
assert.deepEqual(register.read('studio').members.map((m) => m.id), ['studio'], 'a team with no business of its own reads its own register');
const joined = register.join('studio', { teamId: 'sales', joinedBy: 'Owner' });
assert.deepEqual(joined.members.map((m) => [m.id, !!m.joined, m.siren]), [['studio', true, null], ['upkeep', false, '552100554'], ['sales', true, '552100554']], 'the owner joins the studio to it');
assert.deepEqual(joined.others, [], 'the demonstration run is not offered');
const at = (iso) => Date.parse(`${iso}T09:00:00Z`);
const setUpdated = (id, iso) => db.prepare('UPDATE gmao_clients SET updated_at=? WHERE id=?').run(at(iso), id);

// ── An address kept by one team reaches the others, cited ────────────────────────────────────────────────────
const hotel = gmaoOps.saveClient('upkeep', { name: 'Hôtel du Parc', address: '12 rue des Palmiers, Fort-de-France', email: 'accueil@hotelduparc.example' });
setUpdated(hotel.id, '2026-11-02');
let prompt = await registerContext('sales', 'Relancer Hôtel du Parc pour le devis');
assert.match(prompt, /Customer Hôtel du Parc · address: "12 rue des Palmiers, Fort-de-France" \(Maintenance Sud, customer record, 2026-11-02\)/, 'the sales team reads the address maintenance keeps, with its source and date');
assert.match(prompt, /a newer record does not replace an older one by being newer/);
let screen = register.read('sales').facts.find((f) => f.kind === 'customer' && f.fact === 'address');
assert.deepEqual([screen.status, screen.value, screen.values[0].sources[0].team, screen.values[0].sources[0].at], ['single', '12 rue des Palmiers, Fort-de-France', 'Maintenance Sud', at('2026-11-02')], 'the sales screen shows it with its team and date');

// Maintenance changes the address: the next prompt and screen of every other team carry the new one, newly dated.
gmaoOps.saveClient('upkeep', { id: hotel.id, name: 'Hôtel du Parc', address: '4 boulevard Général de Gaulle, Fort-de-France', email: 'accueil@hotelduparc.example' });
setUpdated(hotel.id, '2026-12-08');
prompt = await registerContext('sales', 'Hôtel du Parc');
assert.match(prompt, /"4 boulevard Général de Gaulle, Fort-de-France" \(Maintenance Sud, customer record, 2026-12-08\)/);
assert.doesNotMatch(prompt, /12 rue des Palmiers/, 'a value no record holds any more is gone');
assert.equal(register.read('studio').facts.find((f) => f.fact === 'address').value, '4 boulevard Général de Gaulle, Fort-de-France', 'every team of the business sees it on its screen');
assert.ok(!register.read('sales').facts.some((f) => f.values.some((v) => v.sources.some((s) => s.teamId === 'demo'))), 'a demonstration run is not the owner’s company');

// ── Two records that disagree: one question, both kept, nothing uses either ─────────────────────────────────
const salesHotel = gmaoOps.saveClient('sales', { name: 'HÔTEL DU PARC', address: '12, rue des Palmiers - Fort-de-France', email: 'ACCUEIL@hotelduparc.example' });
db.prepare('UPDATE gmao_clients SET updated_at=? WHERE id=?').run(at('2026-12-09'), salesHotel.id);
const address = register.read('sales').facts.find((f) => f.kind === 'customer' && f.fact === 'address');
assert.equal(address.status, 'disputed', 'the later record does not replace the other');
assert.deepEqual(address.values.map((v) => v.value).sort(), ['12, rue des Palmiers - Fort-de-France', '4 boulevard Général de Gaulle, Fort-de-France']);
assert.equal(register.read('sales').facts.find((f) => f.kind === 'customer' && f.fact === 'email').status, 'agreed', 'the same email in other capitals is one value');

const salesQuestion = teamBrief.brief('sales').sections.decide.filter((l) => l.code === 'facts_disputed');
assert.equal(salesQuestion.length, 1, 'the sales brief asks one question');
assert.equal(salesQuestion[0].count, 1);
assert.deepEqual(salesQuestion[0].refs[0].values.map((v) => v.sources[0].team).sort(), ['Maintenance Sud', 'Ventes'], 'the question says where each value comes from');
assert.equal(gmaoBrief.brief('upkeep').sections.decide.filter((l) => l.code === 'facts_disputed').length, 1, 'the maintenance brief asks it too');
assert.equal(teamBrief.brief('studio').sections.decide.filter((l) => l.code === 'facts_disputed').length, 0, 'a team that holds neither value is not asked');

prompt = await registerContext('sales', 'Hôtel du Parc');
assert.match(prompt, /address: DISPUTED, records disagree; use no value until the owner chooses: .*Ventes, customer record, 2026-12-09.* \/ .*Maintenance Sud, customer record, 2026-12-08/);

// Cited, the disputed fact is dated, opens the register on its subject and states that the records disagree.
let cited = (await registerBlock('sales', 'Hôtel du Parc')).items.find((i) => i.id === address.key);
assert.deepEqual([cited.at, cited.open, cited.exception.kind, cited.exception.values.length], [at('2026-12-09'), { view: 'register', query: 'Hôtel du Parc' }, 'disputed', 2], 'a source is dated, openable and says the records disagree');

const draft = (text) => ({ type: 'sales.saveDraft', recordId: 'case-1', input: { subject: 'Votre devis', body: text } });
for (const text of ['Nous passerons au 12 rue des Palmiers, Fort-de-France.', 'Adresse : 4 BOULEVARD GENERAL DE GAULLE, Fort-de-France']) {
  const decision = await gov.gateAction('sales', sales, draft(text), { role: 'CEO' });
  assert.equal(decision.pass, false, `no action carries a disputed value: ${text}`);
  assert.equal(decision.correctable, true, 'the step can be redone without the value');
  assert.match(decision.error, /^Waiting for the owner: the address of Hôtel du Parc is disputed, waiting for the owner/, 'the team says why it waits');
  assert.doesNotMatch(decision.error, /Palmiers|Gaulle/, 'and names no value: the values are on the owner’s screen');
}
assert.equal((await gov.gateAction('sales', sales, draft('Merci pour votre réponse.'), { role: 'CEO' })).pass, true, 'work that uses neither value goes on');

// ── The owner chooses: the register uses that value, and the other stays out of every action ────────────────
assert.throws(() => register.answer('sales', { key: address.key, value: address.values[0].value, answeredBy: ' ' }), /Write your name first/);
assert.throws(() => register.answer('sales', { key: address.key, value: '1 rue inventée', answeredBy: 'Owner' }), /Choose one of the values/);
const answered = register.answer('sales', { key: address.key, value: '4 Boulevard Général de Gaulle, Fort-de-France', answeredBy: 'Owner' });
assert.deepEqual([answered.status, answered.value, answered.answer.by], ['answered', '4 boulevard Général de Gaulle, Fort-de-France', 'Owner']);
assert.equal(teamBrief.brief('sales').sections.decide.filter((l) => l.code === 'facts_disputed').length, 0, 'the question is gone once answered');
assert.equal((await gov.gateAction('sales', sales, draft('Adresse : 4 boulevard Général de Gaulle, Fort-de-France'), { role: 'CEO' })).pass, true);
const stale = await gov.gateAction('sales', sales, draft('Nous passerons au 12 rue des Palmiers.'), { role: 'CEO' });
assert.match(stale.error, /^Waiting: the owner chose a value for the address of Hôtel du Parc, and this action carries another one/);
assert.doesNotMatch(stale.error, /Palmiers|Gaulle/);
assert.match(await registerContext('sales', 'Hôtel du Parc'), /"4 boulevard Général de Gaulle, Fort-de-France", chosen by the owner on \d{4}-\d{2}-\d{2}; any other value is wrong/);

// Cited, the answered fact holds the owner's choice and says another record still holds the other value.
cited = (await registerBlock('sales', 'Hôtel du Parc')).items.find((i) => i.id === address.key);
assert.deepEqual([cited.detail, cited.exception], ['4 boulevard Général de Gaulle, Fort-de-France', { kind: 'other_value', values: ['12, rue des Palmiers - Fort-de-France'] }], 'an older record under other terms is stated');

// A record that changes again reopens the question: the choice was made among other values.
gmaoOps.saveClient('sales', { id: salesHotel.id, name: 'HÔTEL DU PARC', address: '6 avenue des Caraïbes, Fort-de-France' });
assert.equal(register.read('sales').facts.find((f) => f.key === address.key).status, 'disputed');

// ── What leaves the device ──────────────────────────────────────────────────────────────────────────────────
// The media team's words may reach a provider: records teams with their switch off lend it nothing.
let leaving = register.promptLines('studio', { text: 'Hôtel du Parc' });
assert.equal(leaving.leaves, true);
assert.deepEqual(leaving.lines, [], 'no customer fact of a records team leaves with a media team’s request');
assert.ok(leaving.withheld > 0, 'what was held back is counted');
assert.equal(await registerContext('studio', 'Hôtel du Parc'), '');
// Maintenance turns its switch on: its values may leave, the sales team's still stay.
companies.save({ ...maintenance, privacy: { providers: true } });
leaving = register.promptLines('studio', { text: 'Hôtel du Parc' });
assert.ok(leaving.lines.some((l) => l.includes('Maintenance Sud, customer record')), 'a team that allows providers lends its facts');
assert.ok(!leaving.lines.some((l) => l.includes('Ventes')), 'a team that keeps its records here lends none');
// The sales team itself, its switch off, stays on this device: its prompt reads everything.
const local = register.promptLines('sales', { text: 'Hôtel du Parc' });
assert.equal(local.leaves, false);
assert.ok(local.lines.some((l) => l.includes('Ventes, customer record')) && local.lines.some((l) => l.includes('Maintenance Sud')));

// The hold reason goes into the team's next model call (review 14 R2). The studio's requests may leave the device
// and the sales team keeps its records here: the studio is told neither a value nor whose fact it is. The sales team,
// whose requests stay here, is told which fact, still with no value.
const hold = (id, charter) => gov.gateAction(id, charter, { type: 'sales.saveDraft', recordId: 'case-3', input: { body: 'Rendez-vous au 6 avenue des Caraïbes, Fort-de-France.' } }, { role: 'CEO' });
const studioHold = await hold('studio', studio);
assert.equal(studioHold.pass, false, 'the studio waits too');
assert.match(studioHold.error, /^Waiting for the owner: the address of a customer is disputed, waiting for the owner/);
assert.doesNotMatch(JSON.stringify(studioHold), /Caraïbes|Gaulle|Hôtel du Parc/, 'nothing of the sales team’s record leaves with the studio’s next request');
const salesHold = await hold('sales', sales);
assert.match(salesHold.error, /^Waiting for the owner: the address of Hôtel du Parc is disputed/);
assert.doesNotMatch(JSON.stringify(salesHold), /Caraïbes|Gaulle/);

// The register is built by code: rebuilding changes nothing, and a record removed takes its facts with it.
const before = db.prepare('SELECT COUNT(*) AS n FROM company_register').get().n;
register.refresh();
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM company_register').get().n, before);
db.prepare('UPDATE gmao_clients SET active=0 WHERE id=?').run(salesHotel.id);
assert.equal(register.read('sales').facts.find((f) => f.key === address.key).status, 'single');

// ── Two businesses on one device are never compared ─────────────────────────────────────────────────────────
// The owner's maintenance company and a test team each have a customer called ACME Test, at its own address.
const clim = team('clim', 'Clim Martinique', 'hvac_residential');
const plomb = team('plomb', 'Plomberie Lyon', 'hvac_residential');
const acmeClim = gmaoOps.saveClient('clim', { name: 'ACME Test', address: '12 rue des Palmiers, 97200 Fort-de-France' });
gmaoOps.saveClient('plomb', { name: 'ACME Test', address: '3 quai Saint-Antoine, 69002 Lyon' });
const acme = (id) => register.read(id).facts.find((f) => f.kind === 'customer' && f.subject === 'ACME Test' && f.fact === 'address');
assert.deepEqual([acme('clim').status, acme('clim').value, acme('plomb').status, acme('plomb').value], ['single', '12 rue des Palmiers, 97200 Fort-de-France', 'single', '3 quai Saint-Antoine, 69002 Lyon'], 'each business reads its own customer');
assert.equal(teamBrief.brief('clim').sections.decide.filter((l) => l.code === 'facts_disputed').length + gmaoBrief.brief('clim').sections.decide.filter((l) => l.code === 'facts_disputed').length, 0, 'nobody is asked to choose between them');
const climDraft = { type: 'sales.saveDraft', recordId: 'case-2', input: { subject: 'Visite', body: 'Nous passerons au 12 rue des Palmiers.' } };
assert.equal((await gov.gateAction('clim', clim, climDraft, { role: 'CEO' })).pass, true, 'Martinique writes its customer’s address');
assert.ok(!(await registerContext('clim', 'ACME Test')).includes('Lyon'), 'and never reads Lyon’s');
assert.deepEqual(register.guarded({ companyId: 'clim' }), []);
// Two invoicing identities are two businesses, even when both teams bill.
billing.saveContractProfile('clim', { name: 'Conditions', issuer: { name: 'Clim Martinique SARL', registration: '732829320' } });
billing.saveContractProfile('plomb', { name: 'Conditions', issuer: { name: 'Plomberie Lyon SAS', registration: '418765432' } });
assert.equal(acme('clim').status, 'single');

// The owner may join them; the customers become one question, answered in that register only, and the join is undone.
register.join('clim', { teamId: 'plomb', joinedBy: 'Owner' });
assert.equal(acme('clim').status, 'disputed', 'joined, the two records are compared');
assert.equal((await gov.gateAction('clim', clim, climDraft, { role: 'CEO' })).pass, false, 'and held until the owner chooses');
register.answer('plomb', { key: acme('plomb').key, value: '3 quai Saint-Antoine, 69002 Lyon', answeredBy: 'Owner' });
assert.equal(acme('clim').status, 'answered');
assert.throws(() => register.separate('clim', { teamId: 'upkeep' }), /Team not found/, 'a team of another register cannot be taken out of this one');
const apart = register.separate('clim', { teamId: 'plomb' });
assert.deepEqual(apart.members.map((m) => m.id), ['clim'], 'separated, each reads its own register again');
assert.deepEqual([acme('clim').status, acme('plomb').status], ['single', 'single']);
assert.doesNotMatch(await registerContext('clim', 'ACME Test'), /wrong|chosen by the owner/, 'Lyon’s answer never tells Martinique its own address is wrong');
assert.equal((await gov.gateAction('clim', clim, climDraft, { role: 'CEO' })).pass, true, 'nor holds its draft');
// Joined again, the owner's answer among those very values holds again: the question is not asked twice.
register.join('plomb', { teamId: 'clim' });
assert.deepEqual([acme('clim').status, acme('clim').value], ['answered', '3 quai Saint-Antoine, 69002 Lyon']);
register.separate('plomb', { teamId: 'clim' });
assert.equal(acme('clim').status, 'single');
// One business across teams: the same SIREN keeps two teams together, and the owner cannot split one business.
billing.saveContractProfile('plomb', { name: 'Conditions', issuer: { name: 'Clim Martinique SARL', registration: '73282932000017' } });
assert.deepEqual([acme('clim').status, acme('clim').value], ['answered', '3 quai Saint-Antoine, 69002 Lyon'], 'billing as one business, they read one register, where the owner’s answer holds');
assert.throws(() => register.separate('clim', { teamId: 'plomb' }), /bills as the same business/);
assert.equal(acme('upkeep'), undefined, 'and the first business still reads nothing of theirs');
console.log('Company register passed');
