// Standard 8 of docs/TEAM_OUTCOMES.md, "Agents elsewhere": company context is never sent to an outside
// assistant. A connector for agents on this device is off by default, honours each team's privacy rule, and
// lists what it served.
import assert from 'node:assert/strict';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as gmaoOps from '../../../src/main/db/repos/gmaoOperations.js';
import * as billing from '../../../src/main/db/repos/companyBilling.js';
import * as connector from '../../../src/main/db/repos/agentConnector.js';
import { createAgentConnectorServer } from '../../../src/main/agentConnectorServer.js';
import { makeCharter } from '../../../src/services/company/charter.js';
export {};

const { db } = get();
const team = (id, name, template, extra = {}) => { companies.save({ ...makeCharter({ name, mission: 'Serve customers.' }), id, status: 'active', demoMode: false, template: { id: template }, ...extra }); return id; };
team('upkeep', 'Maintenance Sud', 'hvac_residential');
team('sales', 'Ventes', 'sales_team', { privacy: { providers: true } });
team('studio', 'Studio', 'podcast-studio-v1.0.0');
team('demo', 'Démo', 'sales_team', { demoRun: true, privacy: { providers: true } });
// Maintenance and sales bill as one business, so they read one register: their records about one customer are compared.
for (const id of ['upkeep', 'sales']) billing.saveContractProfile(id, { name: 'Conditions', issuer: { name: 'Sud Services SAS', registration: '552100554' } });
const at = (iso) => Date.parse(`${iso}T09:00:00Z`);
const dated = (row, iso) => db.prepare('UPDATE gmao_clients SET updated_at=? WHERE id=?').run(at(iso), row.id);
dated(gmaoOps.saveClient('upkeep', { name: 'Hôtel du Parc', address: '4 boulevard Général de Gaulle, Fort-de-France', email: 'accueil@hotelduparc.example' }), '2026-12-08');
dated(gmaoOps.saveClient('sales', { name: 'Hôtel du Parc', address: '12 rue des Palmiers, Fort-de-France' }), '2026-12-09');
dated(gmaoOps.saveClient('sales', { name: 'Garage Martin', email: 'contact@garagemartin.example' }), '2026-12-01');
dated(gmaoOps.saveClient('upkeep', { name: 'Clinique Bellevue', address: '3 route de Didier' }), '2026-11-20');
issues.create('upkeep', { title: 'Réparer la clim de la Clinique Bellevue', assigneeRole: 'CEO', createdBy: 'user' });
issues.create('sales', { title: 'Relancer Garage Martin', assigneeRole: 'CEO', createdBy: 'user' });
issues.create('studio', { title: 'Monter l’épisode 12', assigneeRole: 'CEO', createdBy: 'user' });
const records = () => ({
  issues: db.prepare('SELECT count(*) n, max(updated_at) u FROM issues').get(),
  clients: db.prepare('SELECT count(*) n, max(updated_at) u FROM gmao_clients').get(),
  audit: db.prepare('SELECT count(*) n FROM audit_entries').get().n,
});

// ── Off by default: nothing listens and nothing is served ───────────────────────────────────────────────────
const server = createAgentConnectorServer({ port: 0 });
assert.deepEqual(connector.settings(), { enabled: false, port: connector.DEFAULT_PORT, hasToken: false, updatedAt: null });
assert.equal((await server.sync()).listening, false, 'off until the owner switches it on');
assert.throws(() => connector.call('list_teams'), /The connector is off/);

// ── The owner switches it on: one token, shown once, kept only as a hash; it listens on this device only ───
const on = connector.setEnabled(true);
assert.match(on.token, /^bz_[\w-]{40,}$/);
assert.equal(db.prepare('SELECT count(*) n FROM agent_connector WHERE token_hash = ?').get(on.token).n, 0, 'the token itself is not kept');
const status = await server.sync();
assert.equal(status.listening, true);
assert.equal(server.boundAddress().address, '127.0.0.1', 'bound to this device only');
const url = new URL(status.address);
assert.equal(url.pathname, '/mcp');
const raw = (headers = {}, method = 'POST', body = '{}') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: url.port, path: '/mcp', method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', reject); req.end(body);
});
const bearer = (token) => ({ authorization: `Bearer ${token}` });
assert.equal(await raw(), 401, 'no token, no context');
assert.equal(await raw(bearer('bz_guess')), 401, 'a wrong token reads nothing');
assert.equal(await raw({ ...bearer(on.token), host: 'evil.example' }), 403, 'a name rebound to this device by a web page is refused');
assert.equal(await raw({ ...bearer(on.token), origin: 'https://evil.example' }), 403, 'a browser page is refused');
assert.equal(await raw(bearer(on.token), 'GET', undefined), 405);

// ── An agent on this device reads through MCP: what each team's privacy rule allows ────────────────────────
const before = records();
const connect = async (token) => {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { ...bearer(token), 'user-agent': 'test-agent/1.0' } } }));
  return client;
};
const agent = await connect(on.token);
assert.deepEqual((await agent.listTools()).tools.map((t) => [t.name, t.annotations.readOnlyHint]), [['list_teams', true], ['search_register', true], ['list_open_tasks', true]]);
const text = async (name, args = {}) => (await agent.callTool({ name, arguments: args })).content[0].text;

assert.equal(await text('list_teams'), [
  'Maintenance Sud: keeps its records about people and companies on this device. Nothing is served from it until the owner turns on its providers switch.',
  'Ventes: served.', 'Studio: served.'].join('\n'), 'a rehearsal is not a team');
// A fact two records dispute is served as disputed, with no value, and only the served team is cited.
const parc = await text('search_register', { query: 'parc' });
assert.match(parc, /customer Hôtel du Parc · address: DISPUTED, the records disagree and the owner has not chosen; use no value \(Ventes, customer record, 2026-12-09\)/);
assert.doesNotMatch(parc, /Palmiers|Général de Gaulle|hotelduparc|Maintenance Sud/, 'no value is served, and nothing from a team that keeps its records here');
assert.match(await text('search_register', { query: 'garage' }), /customer Garage Martin · email: "contact@garagemartin.example" \(Ventes, customer record, 2026-12-01\)/);
assert.equal(await text('search_register', { query: 'Clinique' }), 'Nothing in the register of the served teams matches "Clinique".');
const tasks = await text('list_open_tasks');
assert.match(tasks, /Ventes · Relancer Garage Martin · CEO · open/);
assert.match(tasks, /Studio · Monter l’épisode 12/);
assert.doesNotMatch(tasks, /Clinique/, 'a records team keeps its tasks too');
assert.equal(await text('list_open_tasks', { team: 'Maintenance Sud' }), 'No open task in the served teams.');
const refused = await agent.callTool({ name: 'search_register', arguments: { query: 'a' } });
assert.equal(refused.isError, true);
assert.deepEqual(records(), before, 'reading changes no record of any team and records nothing in their trail');

// ── Every call is listed for the owner: what it served from which team, and which teams it withheld ────────
const listed = connector.served();
assert.deepEqual(listed.map((c) => [c.tool, c.query, c.client]), [
  ['list_open_tasks', 'Maintenance Sud', 'test-agent/1.0'], ['list_open_tasks', '', 'test-agent/1.0'], ['search_register', 'Clinique', 'test-agent/1.0'],
  ['search_register', 'garage', 'test-agent/1.0'], ['search_register', 'parc', 'test-agent/1.0'], ['list_teams', '', 'test-agent/1.0']], 'newest first; a refused call served nothing and is not listed');
assert.deepEqual(listed.find((c) => c.query === 'parc').served, [{ teamId: 'sales', team: 'Ventes', items: 1 }]);
assert.deepEqual(listed.find((c) => c.query === 'parc').withheld, [{ teamId: 'upkeep', team: 'Maintenance Sud' }]);
assert.deepEqual(listed.find((c) => c.tool === 'list_open_tasks' && !c.query).served.map((s) => [s.team, s.items]), [['Ventes', 1], ['Studio', 1]]);
const upkeepLog = connector.served({ teamId: 'upkeep' });
assert.ok(upkeepLog.length > 0 && upkeepLog.every((c) => !c.served.some((s) => s.teamId === 'upkeep')), 'the maintenance team sees what was withheld from it, and that nothing was served');

// ── The owner turns on the maintenance team's providers switch: its context is served from then on ─────────
companies.save({ ...companies.getById('upkeep'), privacy: { providers: true } });
assert.match(await text('search_register', { query: 'Clinique' }), /customer Clinique Bellevue · address: "3 route de Didier" \(Maintenance Sud, customer record, 2026-11-20\)/);
assert.deepEqual(connector.served({ teamId: 'upkeep', limit: 1 })[0].served, [{ teamId: 'upkeep', team: 'Maintenance Sud', items: 1 }]);

// ── A new token replaces the old one at once; switching off forgets it and stops listening ─────────────────
const next = connector.rotate();
assert.equal(await raw(bearer(on.token)), 401, 'the old token reads nothing');
const again = await connect(next.token);
assert.match((await again.callTool({ name: 'list_teams', arguments: {} })).content[0].text, /Ventes: served\./);
await again.close(); await agent.close();
const taken = createAgentConnectorServer({ port: Number(url.port) });
assert.equal((await taken.sync()).error, 'in_use', 'a port another program holds is said, not stolen');
connector.setEnabled(false);
assert.equal((await server.sync()).listening, false);
assert.equal(connector.verify(next.token), false, 'switched off, the token is forgotten');
assert.equal(connector.settings().hasToken, false);
await taken.stop();
console.log('Agent connector passed');
