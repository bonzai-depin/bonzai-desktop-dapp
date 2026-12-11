import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { OPERATIONAL_ACTIONS, AGENT_SOURCED, ACTOR_NAMED, executeOperationalAction } from '../src/services/company/operationalActions.js';
import { DETERMINISTIC_FIELDS, modelIntakeAction } from '../src/shared/companyIntake.js';
import { runFixture } from './helpers/company-fixture.mjs';

// Review 34, item 3. The company register cites a customer or a supplier an agent wrote as an agent's, and keeps what
// a person entered beside it: an agent's value can agree or disagree with a person's, never replace it (reviews 14,
// 32). That only holds while every way an agent can write one of those records says an agent wrote it. Accepting a
// dossier created the customer as if a person had. So this walks the code from every action an agent can run, and
// each one that can reach such a write must be listed below with how the author is carried, or why none is written.

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const MAIN = 'src/main';
const files = fs.readdirSync(path.join(ROOT, MAIN), { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !f.includes('migrations')).map((f) => path.posix.join(MAIN, f.split(path.sep).join('/')));

/** Each file's top-level declarations with their text, and what its imports are called inside it. */
function parse(file) {
  const text = read(file), lines = text.split('\n'), decls = [];
  lines.forEach((line, i) => {
    const m = /^(?:export\s+)?(?:async\s+)?(?:function\*?\s+|const\s+|let\s+|var\s+)([A-Za-z_$][\w$]*)/.exec(line);
    if (m) decls.push({ name: m[1], start: i });
  });
  const functions = new Map();
  decls.forEach((d, n) => functions.set(d.name, lines.slice(d.start, decls[n + 1]?.start ?? lines.length).join('\n')));
  const spaces = new Map(), named = new Map();
  for (const m of text.matchAll(/import\s+([^;]*?)\s+from\s+["']([^"']+)["']/g)) {
    if (!m[2].startsWith('.')) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[2]));
    const star = /\*\s+as\s+([\w$]+)/.exec(m[1]);
    if (star) spaces.set(star[1], target);
    for (const part of (/\{([^}]*)\}/.exec(m[1])?.[1] || '').split(',')) {
      const [from, as] = part.trim().split(/\s+as\s+/);
      if (from) named.set(as || from, { file: target, name: from });
    }
  }
  return { file, text, functions, spaces, named };
}
const modules = new Map(files.map((f) => [f, parse(f)]));
const key = (file, name) => `${file}#${name}`;

// A write passed as a value counts as much as one called: these names are a reference wherever they stand.
const SINKS = new Set(['saveClient', 'saveSupplier']);
/**
 * What a piece of code calls: its own file's functions, the ones it imports, and `space.fn` of a module it imports.
 * Comments are left out, and a name is a call when a bracket follows it, so a field called `handoff` is no call.
 */
function names(mod, code, self) {
  const out = new Set(), body = code.replace(/(^|\s)\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of body.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)(\s*\()?/g))
    if ((m[3] || SINKS.has(m[2])) && mod.spaces.has(m[1]) && modules.get(mod.spaces.get(m[1]))?.functions.has(m[2])) out.add(key(mod.spaces.get(m[1]), m[2]));
  for (const m of body.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\b(\s*\()?/g)) {
    const from = mod.named.get(m[1]);
    if (!m[2] && !SINKS.has(from?.name || m[1])) continue;
    if (mod.functions.has(m[1]) && m[1] !== self) out.add(key(mod.file, m[1]));
    if (from && modules.get(from.file)?.functions.has(from.name)) out.add(key(from.file, from.name));
  }
  return out;
}
const calls = new Map();
for (const mod of modules.values()) for (const [name, body] of mod.functions) calls.set(key(mod.file, name), names(mod, body, name));

// The writes of a record the register cites by its author: a customer, a purchasing supplier.
const CUSTOMER = key('src/main/db/repos/gmaoOperations.js', 'saveClient');
const SUPPLIER = key('src/main/db/repos/purchasing.js', 'saveSupplier');
const writes = (body) => /save\(\s*["']gmao_clients["']|(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|REPLACE\s+INTO)\s+gmao_clients\b/i.test(body) || /\bput\(\s*[\w$]+\s*,\s*["']supplier["']/.test(body);

/** Every function that can end in one of those writes. */
function reaching() {
  const out = new Set([CUSTOMER, SUPPLIER]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [fn, called] of calls) if (!out.has(fn) && [...called].some((c) => out.has(c))) { out.add(fn); grew = true; }
  }
  return out;
}
const REACH = reaching();

// Where each action an agent can run lands in the main process (ipc/db.js). A namespace whose repository is wrapped
// there is read as the repository plus the wrapper's own text.
const REPO = {
  gmaoCasework: ['src/main/db/repos/gmaoCasework.js'],
  companyIntake: ['src/main/db/repos/companyIntake.js'],
  companySales: ['src/main/db/repos/companySales.js'],
  companyGrants: ['src/main/db/repos/companyGrants.js'],
  companyTenders: ['src/main/db/repos/companyTenders.js', 'src/main/connectors/publicTenders.js'],
  companyBrowser: ['src/main/companyBrowser.js'],
  companyBilling: ['src/main/db/repos/companyBilling.js', 'src/main/connectors/chorusBilling.js'],
  recordOperations: ['src/main/db/repos/recordOperations.js', 'src/main/gmao/recordDelivery.js'],
  purchasing: ['src/main/db/repos/purchasing.js'],
  gmaoMaintenance: ['src/main/db/repos/gmaoMaintenance.js'],
};
const IPC = modules.get('src/main/ipc/db.js');

/** Whether a repository function can reach one of the writes. */
const reaches = (file, name) => REACH.has(key(file, name));
/** The text ipc/db.js wraps round a repository, read as code of its own. */
const wrapper = (from, to) => ({ ...IPC, text: IPC.text.slice(IPC.text.indexOf(from), IPC.text.indexOf(to)) });
const WRAPPED = { companyGrants: wrapper('const grants = {', 'const tenders ='), companyIntake: wrapper('const intake = {', 'const operationalRepos') };
/** The same for a method of a namespace: the function of its repository, else any code of the file that builds it. */
function methodReaches(namespace, method) {
  const [repo, ...built] = [...REPO[namespace].map((file) => modules.get(file)), ...(WRAPPED[namespace] ? [WRAPPED[namespace]] : [])];
  assert.ok(repo && built.every((mod) => mod?.text), `${namespace} is read by this test`);
  if (repo.functions.has(method) && reaches(repo.file, method)) return true;
  const whole = [...(repo.functions.has(method) ? [] : [repo]), ...built].filter((mod) => new RegExp(`\\b${method}\\b`).test(mod.text));
  assert.ok(repo.functions.has(method) || whole.length, `${namespace}.${method} is found where it is written`);
  return whole.some((mod) => [...names(mod, mod.text, null)].some((fn) => REACH.has(fn)));
}

/** The actions an agent can run that can reach a customer or supplier write, by their action type. */
function agentWrites() {
  const out = new Set();
  // 1. The record engines (operationalActions.js): `prefix.method` runs `repo.method` of its namespace.
  for (const [type, spec] of Object.entries(OPERATIONAL_ACTIONS)) {
    assert.ok(REPO[spec.namespace], `${spec.namespace} has its repository named in this test`);
    if (methodReaches(spec.namespace, spec.method)) out.add(type);
  }
  // 2. The team conversations and dossiers: one handler, one repository call per action type.
  const handler = IPC.text.slice(IPC.text.indexOf("ipcMain.handle('db:teams:execute'"), IPC.text.indexOf('durable company automation runtime'));
  const team = [...handler.matchAll(/type==='(team\.\w+)'\?(\w+)\.(\w+)\(/g)];
  assert.ok(team.length >= 11, 'every team action of the handler is read');
  for (const [, type, space, fn] of team) if (reaches(IPC.spaces.get(space), fn)) out.add(type);
  // 3. The work order and field actions (gmao.js executeLocalAction): each calls the desktop bridge by the name of
  // the repository function behind it.
  const service = read('src/services/company/gmao.js');
  const local = service.slice(service.indexOf('export async function executeLocalAction'));
  const bridge = new Map([...service.matchAll(/^export (?:const|async function|function) (\w+)[^\n]*?requireApi\(\)\.(\w+)/gm)].map((m) => [m[1], m[2]]));
  const maintenance = ['src/main/db/repos/gmao.js', 'src/main/db/repos/gmaoOperations.js'];
  for (const block of local.split(/\n\s+case "/).slice(1)) {
    const type = block.slice(0, block.indexOf('"'));
    const called = [...block.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => bridge.get(m[1]) || m[1]);
    if (called.some((fn) => maintenance.some((file) => modules.get(file).functions.has(fn) && REACH.has(key(file, fn))))) out.add(type);
  }
  return out;
}

// How the author is carried by each action that can reach such a write. A new one fails this test until it is listed
// here, and listed with the check that proves it.
const CARRIED = {
  // Marked where the agent's action leaves the renderer (executeOperationalAction).
  'billing.saveCustomer': 'sourced',
  'purchasing.saveSupplier': 'sourced',
  // The main process knows the member who acts: test/fixtures/company/team-dossiers.js.
  'team.acceptDossier': 'actor',
  // An agent's acceptance never creates the site, so never its customer: test/fixtures/company/work-found.js and
  // the note on companySales.js acceptHandoff.
  'sales.acceptHandoff': 'none',
};

test('the only writes of a customer or a supplier the register cites are the two that record who wrote', () => {
  const found = [];
  for (const mod of modules.values()) for (const [name, body] of mod.functions) if (writes(body)) found.push(key(mod.file, name));
  assert.deepEqual(found.sort(), [CUSTOMER, SUPPLIER].sort());
  for (const fn of [CUSTOMER, SUPPLIER]) {
    const [file, name] = fn.split('#');
    assert.match(modules.get(file).functions.get(name), /writtenByAgent === true/, `${name} reads who wrote`);
  }
});

test('every action an agent can run that can write a customer or a supplier says an agent wrote it', () => {
  const found = [...agentWrites()].sort();
  assert.deepEqual(found, Object.keys(CARRIED).sort(), 'an action that can write a customer or a supplier is listed with how its author is carried');
  for (const [type, how] of Object.entries(CARRIED)) if (how === 'sourced') assert.ok(AGENT_SOURCED.has(type), `${type} is marked as an agent's`);
  // The mark is not a thing an agent sets: only the two dispatchers that know an agent acts do.
  assert.deepEqual([...AGENT_SOURCED].sort(), Object.keys(CARRIED).filter((t) => CARRIED[t] === 'sourced').sort());
  // The dossier's customer is created with the member's role read by the main process.
  const dossiers = modules.get('src/main/db/repos/teamDossiers.js').functions.get('acceptDossier');
  assert.match(dossiers, /saveClient\([^)]*writtenByAgent: byAgent\(actor\)/s);
  // An agent's acceptance of sold work is the entry that never creates a site.
  assert.match(modules.get('src/main/db/repos/companySales.js').functions.get('acceptHandoff'), /createSite:\s*false/);
  assert.match(modules.get('src/main/db/repos/companySales.js').functions.get('accept'), /input\.createSite===true/);
});

// Review 37, item 9. Intake is the other way a model writes a customer or a supplier: what it reads at 0.9 or more is
// filed without the owner having read it. Those records were saved as a person's.
test("what the intake model files without the owner is an agent's record; the owner's confirmation and a sheet read by code are not", () =>
  runFixture('test/fixtures/company/intake-record-author.js', /Intake record author passed/));

test('every customer or supplier intake writes says whether the model read it, and the one that cannot is out of the model\'s reach', () => {
  const records = modules.get('src/main/db/repos/intakeRecords.js'), apply = records.functions.get('applyIntakeRecord');
  // The two saves of the function that files a row carry who read it.
  const saves = [...apply.matchAll(/(?:operations\.saveClient|purchasing\.saveSupplier)\(id, \{[\s\S]*?\n\s*\}\);/g)].map((m) => m[0]);
  assert.equal(saves.length, 2, 'the customer and the supplier saves of a filed row');
  for (const save of saves) assert.match(save, /writtenByAgent: byModel/, save.slice(0, 40));
  // Intake's main process says it: the row's own reading, and never the owner's decision.
  const intake = modules.get('src/main/db/repos/companyIntake.js');
  assert.match(intake.functions.get('apply'), /applyIntakeRecord\([\s\S]*?byModel\(a\.data, decision\)/);
  assert.match(intake.functions.get('finishChunk'), /readBy: mapped \? "code" : "model"/);
  // The third write names a register's customer, read from a line only a reader makes: a model's row never carries it.
  const others = [...records.text.matchAll(/(?:operations\.saveClient|purchasing\.saveSupplier)\(/g)].length;
  assert.equal(others, 3, 'a new write of a customer or a supplier in intake is listed here with who read it');
  assert.match(records.functions.get('registerSite'), /d\.register\?\.client \|\| d\.referenceIssuer/);
  assert.ok(DETERMINISTIC_FIELDS.includes('register'));
  const stripped = modelIntakeAction({ type: 'maintenance_document', data: { site: 'HQ', register: { client: 'ACME' }, referenceIssuer: 'ACME' }, confidence: 1 });
  assert.equal(Object.hasOwn(stripped.data, 'register'), false);
  for (const call of [...apply.matchAll(/registerSite\(id, ([^)]*)\)/g)]) assert.ok(/d\.register \?/.test(apply.slice(apply.indexOf(call[0]) - 80, apply.indexOf(call[0]))) || /\{ site: code \}/.test(call[1]), call[0]);
});

// The trail said the owner saved what a team's agent saved (companyBilling.js). The engine that carries out an agent's
// action names the acting role; what the action itself says about who acts is not heard.
test("a billing save an agent carries out reaches the main process with the agent's role, whatever the action says", async () => {
  const calls = [];
  const bridge = (name) => async (companyId, input) => (calls.push([name, input]), { id: 'saved' });
  globalThis.window = { electronAPI: { db: { companyBilling: { saveCustomer: bridge('saveCustomer'), saveContractProfile: bridge('saveContractProfile') }, purchasing: { saveSupplier: bridge('saveSupplier') } } } };
  try {
    await executeOperationalAction('team', 'billing.saveContractProfile', { input: { name: 'Conditions', actorRole: 'owner' } }, { role: 'Billing' });
    await executeOperationalAction('team', 'billing.saveCustomer', { input: { name: 'Mairie', actorRole: 'owner', writtenByAgent: false } }, { role: 'Billing' });
    // Without a role, an action this engine runs is still an agent's, never the owner's.
    await executeOperationalAction('team', 'billing.saveContractProfile', { input: { name: 'Conditions', actorRole: 'owner' } });
    // A save whose engine does not name the actor carries no claim of one.
    await executeOperationalAction('team', 'purchasing.saveSupplier', { input: { name: 'Hydro', actorRole: 'owner' } }, { role: 'PurchasingManager' });
    assert.deepEqual(calls, [
      ['saveContractProfile', { name: 'Conditions', actorRole: 'Billing' }],
      ['saveCustomer', { name: 'Mairie', writtenByAgent: true, actorRole: 'Billing' }],
      ['saveContractProfile', { name: 'Conditions', actorRole: 'agent' }],
      ['saveSupplier', { name: 'Hydro', writtenByAgent: true }],
    ]);
  } finally { delete globalThis.window; }
  assert.deepEqual([...ACTOR_NAMED].sort(), ['billing.saveContractProfile', 'billing.saveCustomer']);
  // The registry hands the engine who acts.
  assert.match(read('src/services/company/skillsRegistry.js'), /executeOperationalAction\(companyId, actionType, params, ctx\)/);
});

test("the trail names who saved a customer or a contract's billing terms: the owner's form, or the agent's role", () =>
  runFixture('test/fixtures/company/billing-save-actor.js', /Billing save actor passed/));

