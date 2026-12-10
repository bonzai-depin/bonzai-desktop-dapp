import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as approvals from '../../../src/main/db/repos/approvals.js';
import * as gmaoOps from '../../../src/main/db/repos/gmaoOperations.js';
import * as register from '../../../src/main/db/repos/companyRegister.js';
import * as teamBrief from '../../../src/main/db/repos/teamBrief.js';
import * as gmaoBrief from '../../../src/main/db/repos/gmaoBrief.js';
import { makeCharter, VETO_MODES } from '../../../src/services/company/charter.js';
import * as gov from '../../../src/services/company/governance.solo.js';
import { registerContext, registerBlock } from '../../../src/services/company/companyRegister.js';

// A company's teams work from the same facts. A customer's address changed in one team's record reaches every
// other team's next prompt and screen with its source and date. Two records that disagree are both kept: the
// owner is asked once, and no action carries either value until they choose. A newer record wins nothing by
// being newer. A records team's facts never leave the device unless that team's providers switch is on.
const { db } = get();
const METHODS = {
  registerPrompt: (id, o) => register.promptLines(id, o || {}),
  registerGuarded: () => register.guarded(),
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
assert.equal(register.read('studio').facts.find((f) => f.fact === 'address').value, '4 boulevard Général de Gaulle, Fort-de-France', 'every team of the device sees it on its screen');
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
  assert.match(decision.error, /Waiting for the owner: the records disagree on the address of Hôtel du Parc/, 'the team says why it waits');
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
assert.match(stale.error, /the owner chose "4 boulevard Général de Gaulle, Fort-de-France" for the address of Hôtel du Parc/);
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

// The register is built by code: rebuilding changes nothing, and a record removed takes its facts with it.
const before = db.prepare('SELECT COUNT(*) AS n FROM company_register').get().n;
register.refresh();
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM company_register').get().n, before);
db.prepare('UPDATE gmao_clients SET active=0 WHERE id=?').run(salesHotel.id);
assert.equal(register.read('sales').facts.find((f) => f.key === address.key).status, 'single');
console.log('Company register passed');
