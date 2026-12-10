import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as gmaoOps from '../../../src/main/db/repos/gmaoOperations.js';
import * as gmao from '../../../src/main/db/repos/gmao.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import * as teamBrief from '../../../src/main/db/repos/teamBrief.js';
import * as gmaoBrief from '../../../src/main/db/repos/gmaoBrief.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';
import { registerContext, registerBlock } from '../../../src/services/company/companyRegister.js';
import { selectContext } from '../../../src/shared/contextSelection.js';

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
// The record changes back (review 14 R5): the old answer was retired when the record changed, so the owner is asked
// again rather than told a choice made before the change still stands.
gmaoOps.saveClient('sales', { id: salesHotel.id, name: 'HÔTEL DU PARC', address: '12, rue des Palmiers - Fort-de-France' });
assert.equal(register.read('sales').facts.find((f) => f.key === address.key).status, 'disputed', 'a record changed back asks again');
assert.equal(teamBrief.brief('sales').sections.decide.filter((l) => l.code === 'facts_disputed').length, 1);
gmaoOps.saveClient('sales', { id: salesHotel.id, name: 'HÔTEL DU PARC', address: '6 avenue des Caraïbes, Fort-de-France' });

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
// A team deleted takes along the answers its records were part of (review 14 R5).
const acmeAnswers = () => db.prepare('SELECT COUNT(*) AS n FROM company_register_scoped_answers WHERE subject_key=?').get(register.fold('ACME Test')).n;
assert.ok(acmeAnswers() > 0);
companies.dissolve('plomb');
assert.deepEqual([acme('clim').status, acmeAnswers()], ['single', 0], 'Lyon’s answer goes with Lyon');

// ── One phone number however it is written (review 14 R4) ──────────────────────────────────────────────────────
// Two Martinique teams bill as one business. The same mobile written the international way, the national way, or
// with the metropolitan prefix is one value: nobody is asked to choose between a number and itself.
const fdf = team('fdf', 'Froid Fort-de-France', 'hvac_residential');
team('lamentin', 'Froid Lamentin', 'hvac_residential');
gmao.saveContract('fdf', { timezone: 'America/Martinique' });
gmao.saveContract('lamentin', { timezone: 'America/Martinique' });
for (const id of ['fdf', 'lamentin']) billing.saveContractProfile(id, { name: 'Conditions', issuer: { name: 'Froid Antilles SARL', registration: '801234567' } });
const phoneOf = (name) => register.read('fdf').facts.find((f) => f.kind === 'customer' && f.subject === name && f.fact === 'phone');
gmaoOps.saveClient('fdf', { name: 'Boulangerie Rivière', phone: '+596 696 12 34 56' });
gmaoOps.saveClient('lamentin', { name: 'Boulangerie Rivière', phone: '0696 12 34 56' });
gmaoOps.saveClient('fdf', { name: 'Pharmacie Océane', phone: '+33 6 96 12 34 57' });
gmaoOps.saveClient('lamentin', { name: 'Pharmacie Océane', phone: '0696 12 34 57' });
gmaoOps.saveClient('fdf', { name: 'Garage Hibiscus', phone: '+33 6 12 34 56 78' });
gmaoOps.saveClient('lamentin', { name: 'Garage Hibiscus', phone: '06 12 34 56 78' });
for (const name of ['Boulangerie Rivière', 'Pharmacie Océane', 'Garage Hibiscus']) assert.equal(phoneOf(name).status, 'agreed', `${name}: one number, written two ways`);
assert.equal(teamBrief.brief('fdf').sections.decide.filter((l) => l.code === 'facts_disputed').length, 0, 'no question about a number and itself');
// Two numbers are still two numbers.
gmaoOps.saveClient('fdf', { name: 'Cave Diamant', phone: '0696 12 34 56' });
gmaoOps.saveClient('lamentin', { name: 'Cave Diamant', phone: '0696 65 43 21' });
assert.equal(phoneOf('Cave Diamant').status, 'disputed');
// A team abroad writes its own country's numbers the national way: a London office's "020…" is the "+44 20…" the
// Martinique team wrote.
team('londres', 'Bureau Londres', 'hvac_residential');
gmao.saveContract('londres', { timezone: 'Europe/London' });
billing.saveContractProfile('londres', { name: 'Conditions', issuer: { name: 'Froid Antilles SARL', registration: '801234567' } });
gmaoOps.saveClient('fdf', { name: 'Hotel Kensington', phone: '+44 20 7946 0018' });
gmaoOps.saveClient('londres', { name: 'Hotel Kensington', phone: '020 7946 0018' });
assert.equal(phoneOf('Hotel Kensington').status, 'agreed', 'each team’s numbers are read in its own country');
// An owner's answer recorded before numbers were compared this way (their digits alone) still holds among the very
// same values: the upgrade asks nothing again.
const cave = phoneOf('Cave Diamant');
db.prepare('INSERT INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) VALUES (?,?,?,?,?,?,?,?)')
  .run(register.factsFor('fdf').find((f) => f.key === cave.key).scope, 'customer', register.fold('Cave Diamant'), 'phone', '0696 12 34 56', '0696123456\n0696654321', 'Owner', 1);
gmaoOps.saveClient('fdf', { name: 'Cave Diamant Annexe', phone: '0696 00 00 00' });
assert.deepEqual([phoneOf('Cave Diamant').status, phoneOf('Cave Diamant').value], ['answered', '0696 12 34 56']);

// ── A read of an unchanged register writes nothing and reads no record (review 14 R7) ───────────────────────────
// Every step of every team reads the register: it is rebuilt when a record it is built from changes, and only that
// team's records are read again.
const watched = (fn) => {
  const prepared = [], prepare = db.prepare;
  db.prepare = function (sql) { prepared.push(sql); return prepare.call(this, sql); };
  try { fn(); } finally { db.prepare = prepare; }
  return prepared;
};
register.read('fdf');
const writes = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i, records = /FROM (gmao_|company_billing_profiles|purchasing_)/;
let sql = watched(() => { register.read('fdf'); register.guarded({ companyId: 'lamentin' }); register.promptLines('sales', { text: 'Hôtel du Parc' }); register.briefLine('fdf'); });
assert.deepEqual(sql.filter((q) => writes.test(q) || records.test(q)), [], 'an unchanged register is read without a write and without reading a record');
// Two saves before the next read (an upsert while the team's change is already noted) are both taken in.
gmaoOps.saveClient('lamentin', { name: 'Cave Diamant', phone: '0696 65 43 22' });
gmaoOps.saveClient('lamentin', { name: 'Glacier Coco', phone: '0696 11 11 11' });
sql = watched(() => register.read('fdf'));
// The customers, sites, contracts and suppliers of the changed team alone; which business each team bills as is
// read again whole (a few billing terms), since a change may move a team to another register.
const derived = sql.filter((q) => /FROM (gmao_clients|gmao_sites|gmao_service_contracts|purchasing_records)\b/.test(q));
assert.ok(derived.length >= 4 && derived.every((q) => q.includes('json_each')), 'only the changed team’s records are read again');
assert.ok(phoneOf('Glacier Coco') && phoneOf('Cave Diamant').values.length === 3, 'both saves are in');

// ── What a prompt carries stays small (review 14 R6) ───────────────────────────────────────────────────────────
// A market hall with forty stalls, each kept as a customer record: one email agreed by forty records, forty addresses.
for (let i = 0; i < 40; i++) gmaoOps.saveClient('fdf', { name: 'Marché Central', email: 'contact@marche.example', address: `${i + 1} allée du Marché, Fort-de-France` });
const market = register.promptLines('fdf', { text: 'Relancer le Marché Central' });
const emailLine = market.lines.find((l) => l.includes('Marché Central · email'));
assert.match(emailLine, /"contact@marche\.example" \((Froid Fort-de-France, customer record, \d{4}-\d{2}-\d{2}; ){3}and 37 more record\(s\)\)$/, 'a value cites three records and counts the others');
assert.ok(market.lines.every((l) => l.length <= 600), 'no line is longer than 600 characters');
assert.ok(market.lines.find((l) => l.includes('Marché Central · address')).endsWith('…'), 'forty addresses are cut, not sent whole');
assert.ok(market.lines.join('\n').length <= 6000, 'the lines together stay within the register’s cap');
const marketBlock = await registerBlock('fdf', 'Relancer le Marché Central');
const marketCall = selectContext({ text: 'Relancer le Marché Central', blocks: [marketBlock] });
assert.ok(marketCall.chars <= 6000 && marketCall.sent.length >= 2, `the register takes ${marketCall.chars} characters of the call, header included`);
assert.ok(marketCall.sent.every((s) => /Marché Central/.test(s.text)), 'and only the facts of what the task names');
// ── An email keeps its accents; an address written short, or without its town, agrees (review 14 LOWs) ─────────────
const factOf = (name, fact) => register.read('fdf').facts.find((f) => f.kind === 'customer' && f.subject === name && f.fact === fact);
// "josé@" and "jose@" are two mailboxes: folding the accent away hid a disagreement. Capitals still do not count.
gmaoOps.saveClient('fdf', { name: 'Atelier José', email: 'josé@atelier.example' });
gmaoOps.saveClient('lamentin', { name: 'Atelier José', email: 'JOSÉ@Atelier.example' });
assert.equal(factOf('Atelier José', 'email').status, 'agreed', 'one mailbox in other capitals');
gmaoOps.saveClient('lamentin', { name: 'Atelier José', email: 'jose@atelier.example' });
assert.deepEqual([factOf('Atelier José', 'email').status, factOf('Atelier José', 'email').values.length], ['disputed', 2], 'an accent makes another mailbox');
// "bd" is "boulevard", and an address with its postcode and town is the same address without them.
gmaoOps.saveClient('fdf', { name: 'Hôtel Bambou', address: '12 bd du Général de Gaulle' });
gmaoOps.saveClient('lamentin', { name: 'Hôtel Bambou', address: '12 boulevard du Général de Gaulle, 97200 Fort-de-France' });
assert.deepEqual([factOf('Hôtel Bambou', 'address').status, factOf('Hôtel Bambou', 'address').value], ['agreed', '12 boulevard du Général de Gaulle, 97200 Fort-de-France'], 'written short and written whole: one address, shown whole');
// A town alone names no address, and two numbers in one street are two addresses.
gmaoOps.saveClient('fdf', { name: 'Hôtel Mangue', address: 'Fort-de-France' });
gmaoOps.saveClient('lamentin', { name: 'Hôtel Mangue', address: '3 rue Victor Hugo, Fort-de-France' });
assert.equal(factOf('Hôtel Mangue', 'address').status, 'disputed', 'a town alone agrees with no address');
gmaoOps.saveClient('fdf', { name: 'Hôtel Lilas', address: '5 rue des Lilas' });
gmaoOps.saveClient('lamentin', { name: 'Hôtel Lilas', address: '15 rue des Lilas' });
assert.equal(factOf('Hôtel Lilas', 'address').status, 'disputed', '5 and 15 are two doors');
// An answer the owner gave before (abbreviations as written, emails without accents) still holds among the same values.
gmaoOps.saveClient('fdf', { name: 'Villa Corail', address: '8 av des Flamboyants' });
gmaoOps.saveClient('lamentin', { name: 'Villa Corail', address: '9 av des Flamboyants' });
gmaoOps.saveClient('fdf', { name: 'Studio Hélène', email: 'hélène@studio.example' });
gmaoOps.saveClient('lamentin', { name: 'Studio Hélène', email: 'contact@studio.example' });
for (const [name, fact, value, among] of [['Villa Corail', 'address', '8 av des Flamboyants', '8 av des flamboyants\n9 av des flamboyants'], ['Studio Hélène', 'email', 'hélène@studio.example', 'contact@studio.example\nhelene@studio.example']]) {
  assert.equal(factOf(name, fact).status, 'disputed');
  db.prepare('INSERT INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(factOf(name, fact).scope, 'customer', register.fold(name), fact, value, among, 'Owner', 1);
}
gmaoOps.saveClient('fdf', { name: 'Glacier Coco Annexe', phone: '0696 22 22 22' });
assert.deepEqual([factOf('Villa Corail', 'address').status, factOf('Villa Corail', 'address').value], ['answered', '8 av des Flamboyants']);
assert.deepEqual([factOf('Studio Hélène', 'email').status, factOf('Studio Hélène', 'email').value], ['answered', 'hélène@studio.example']);
console.log('Company register passed');
