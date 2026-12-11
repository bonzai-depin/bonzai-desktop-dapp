import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { LOCAL_HOSTS, isLocalHost, cleanAddress } from './helpers/local-host.mjs';
import { entriesOf, importsOf, walk, warm, prepare, staleScripts } from './helpers/warm-server.mjs';
import { LOCAL_SERVER_PORTS } from './helpers/local-servers.mjs';

// Browser tests refuse every host but this machine, and this machine answers to localhost, 127.0.0.1 and [::1]: a dev
// server on macOS often listens on [::1] only. Tests that listed the hosts themselves named one or two of them, so they
// failed when BONZAI_UI_URL named the third, and the next test copied the list. Every browser test asks the shared
// helper instead (test/helpers/local-host.mjs).
const dir = new URL('.', import.meta.url).pathname;
const LOOPBACK = /127\.0\.0\.1|localhost|::1/;

test('this machine is every name it answers to, and nothing that only looks like it', () => {
  assert.deepEqual([...LOCAL_HOSTS].sort(), ['127.0.0.1', '[::1]', 'localhost']);
  for (const address of ['http://[::1]:5199/src/main.ts', 'http://127.0.0.1:5173/', 'http://localhost:5173/', new URL('http://[::1]:65000/health')])
    assert.equal(isLocalHost(address), true, String(address));
  for (const address of ['https://example.com/', 'http://127.0.0.1.example.com/', 'http://localhost.example/', 'http://[::2]/', 'data:text/plain,x', 'not an address'])
    assert.equal(isLocalHost(address), false, String(address));
});

test('no browser test decides by itself which host is this machine', () => {
  const own = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.browser.test.mjs'))) {
    readFileSync(join(dir, name), 'utf8').split('\n').forEach((line, i) => {
      // A host name compared with, or looked up in, a list of loopback names.
      if (/\.hostname\b/.test(line) && LOOPBACK.test(line)) own.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(own, [], 'use keepLocal(page) or isLocalHost from test/helpers/local-host.mjs');
});

// Review 37, item 13. Every browser test glues a path to BONZAI_UI_URL. Given as "http://localhost:5199/", the address
// became "//src/…", which the dev server answers with the whole app: tests ran inside the app, lost their component's
// styles, and failed or passed for the wrong reason. The shared helpers read the address without that slash.
test('a server address given with a trailing slash is read without it by a test that loads a shared helper', () => {
  assert.equal(cleanAddress('http://[::1]:5199/'), 'http://[::1]:5199');
  assert.equal(cleanAddress('http://localhost:5173///'), 'http://localhost:5173');
  assert.equal(cleanAddress('http://localhost:5173/app/'), 'http://localhost:5173/app', 'a served folder keeps its name');
  assert.equal(cleanAddress('http://127.0.0.1:5173'), 'http://127.0.0.1:5173');
  assert.equal(cleanAddress(undefined), '');
  // As a test meets it: the helper is loaded at the top, and the test's own first line reads the address.
  const read = (helper, address) => {
    const env = { ...process.env };
    delete env.BONZAI_UI_URL;
    if (address !== undefined) env.BONZAI_UI_URL = address;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import "./test/helpers/${helper}"; const url = process.env.BONZAI_UI_URL; console.log(url === undefined ? "unset" : url + "/src/assets/tokens.css");`],
      { cwd: new URL('..', import.meta.url).pathname, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  for (const helper of ['local-host.mjs', 'served-deps.mjs']) {
    assert.equal(read(helper, 'http://[::1]:5199/'), 'http://[::1]:5199/src/assets/tokens.css', helper);
    assert.equal(read(helper, 'http://[::1]:5199'), 'http://[::1]:5199/src/assets/tokens.css', helper);
    // A test with no server is skipped as before: the helper invents no address.
    assert.equal(read(helper, undefined), 'unset', helper);
  }
});

// Every browser test, not only those of the company views: 81 of them read the address themselves, so a server given
// with a trailing slash still ran them inside the whole app. A test that loads the helper only inside its body cleans
// the address after its own first line has read it, so the import stands with the file's first imports.
test('every browser test loads a shared helper at its top, where the address is read', () => {
  const without = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.browser.test.mjs'))) {
    const text = readFileSync(join(dir, name), 'utf8');
    if (!/^import [^;\n]*["']\.\/helpers\/(?:local-host|served-deps)\.mjs["']/m.test(text)) without.push(name);
  }
  assert.deepEqual(without, [], "import './helpers/local-host.mjs' with the file's first imports");
});

// The app's own servers. A page that loads a module which calls the media server (65000) or the local model server
// (3002) can make that call, and the owner may be running BonzAI while tests run: a call that went through would read
// or change their models, history and running work. Such a test guards its browser with helpers/local-servers.mjs, so
// every call is answered by the test or refused by name.
// Which tests those are is read from the callers, never from a list of views or from a test's name. The rule first
// named four views (the app, the company workspace, its dashboard, Roleplay), and agent-team-services reached
// /pipelines/plan on the media server through a view that list did not hold (review 52). A caller is a module under
// src whose code names one of those servers (its port, the port the app publishes, or the address the app is given
// for it) and makes a network call. A test reaches one from what it loads in its page: the main entry when it opens
// the server's root, another page's script, each address under /src it imports, and from there every import on disk,
// static or on demand. Reading a source from disk, or importing only a style sheet, loads nothing; a comment names a
// server without calling it; and a module that only writes an address for a picture or a player calls nothing itself.
const repo = join(dir, '..');
const onDisk = (path) => [path, `${path}.js`, `${path}.ts`, `${path}.vue`, `${path}.mjs`, join(path, 'index.js'), join(path, 'index.ts')].find((p) => existsSync(p) && statSync(p).isFile());
/** What a source imports: at once, re-exported, or on demand. */
const specifiersOf = (code) => [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'`]([^"'`\n]+)["'`]/g)].map((m) => m[1]);
const sourceImports = new Map();
/** The files under src a source file imports, at once or on demand: a view loaded on demand is still mounted. */
function importedBy(file) {
  if (sourceImports.has(file)) return sourceImports.get(file);
  const out = [];
  sourceImports.set(file, out);
  if (!/\.(?:vue|m?js|ts)$/.test(file)) return out;
  for (const spec of specifiersOf(readFileSync(join(repo, file), 'utf8'))) {
    const path = spec.replace(/[?#].*$/, '');
    const found = path.startsWith('.') ? onDisk(resolve(repo, dirname(file), path)) : path.startsWith('/src/') ? onDisk(join(repo, path)) : null;
    if (found?.startsWith(join(repo, 'src/'))) out.push(found.slice(repo.length + 1));
  }
  return out;
}
/** A source without its comments. The two slashes of an address ("http://…") are not one. */
const codeOf = (source) => source.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`\\])\/\/[^\n]*/g, '$1');
// The servers as a source names them: one of their ports as a number, the port the app publishes for the media server,
// or the address the app is given for it.
const NAMES_SERVER = new RegExp(`(?<![\\w.])(?:${LOCAL_SERVER_PORTS.join('|')})(?!\\w)|\\bBONZAI_SERVER_PORT\\b|\\bAPI_BASE\\b`);
const MAKES_CALL = /\b(?:fetch|EventSource|WebSocket|XMLHttpRequest|sendBeacon)\s*\(|\baxios\b|\bio\s*\(/;
/** Whether a source calls the media or the model server: it names one in its code, and it makes a network call. */
const callsServersIn = (source) => { const code = codeOf(source); return NAMES_SERVER.test(code) && MAKES_CALL.test(code); };
const callers = new Map();
function callsServers(file) {
  if (!callers.has(file)) callers.set(file, /\.(?:vue|m?js|ts)$/.test(file) && callsServersIn(readFileSync(join(repo, file), 'utf8')));
  return callers.get(file);
}
const opensRoot = (text) => /\.goto\(\s*(?:url|`\$\{url\}\/?(?:[#?][^`]*)?`|url\s*\+\s*["'`]\/?(?:[#?][^"'`]*)?["'`])\s*[,)]/.test(text);
/** What a test loads in its page: the scripts of the pages it opens and the addresses under /src it names. */
function loadedInPage(text) {
  const out = new Set();
  for (const [, address, style] of text.matchAll(/(?<=["'`}])(\/src\/[\w@./-]+\.(?:vue|m?js|ts))(?![\w.-])(\?vue&type=style)?/g)) if (!style && existsSync(join(repo, address))) out.add(address.slice(1));
  const pages = [...(opensRoot(text) ? ['index.html'] : []), ...[...text.matchAll(/\$\{url\}\/([\w.-]+\.html)/g)].map((m) => m[1]).filter((page) => existsSync(join(repo, page)))];
  for (const page of pages) for (const [, script] of readFileSync(join(repo, page), 'utf8').matchAll(/src=["'](\/src\/[^"']+)["']/g)) out.add(script.slice(1));
  return [...out];
}
/** The imports that lead from what a test loads to the nearest module that calls the servers, or null where its tree holds none. */
function reachesCaller(text) {
  const seen = new Set(), queue = loadedInPage(text), via = new Map();
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (callsServers(file)) { const path = [file]; while (via.has(path[0])) path.unshift(via.get(path[0])); return path; }
    for (const next of importedBy(file)) if (!seen.has(next)) { if (!via.has(next)) via.set(next, file); queue.push(next); }
  }
  return null;
}
const guardsServers = (text) => /^import [^;\n]*\bguardLocalServers\b[^;\n]*["']\.\/helpers\/local-servers\.mjs["']/m.test(text) && /\bguardLocalServers\(/.test(text.replace(/^import [^\n]*\n/gm, ''));
// The tests that reached a caller without a guard on the day the rule followed the callers (2026-12-11): 114 then, and
// none since the same day, when each was guarded. The list stays as the ratchet: no test joins it, and it never grows.
const OWED_AT_MOST = 0;
const owed = JSON.parse(readFileSync(join(dir, 'fixtures/servers-guard-owed.json'), 'utf8'));
/** What the rule holds against one test: the way from its page to a caller, where it has no guard and is owed none. */
const unguardedWay = (name, text) => { const path = reachesCaller(text); return path && !guardsServers(text) && !owed.includes(name) ? `${name}: ${path.join(' > ')}` : null; };

test('a browser test whose page reaches a module that calls the media or model server answers or refuses every call to them', () => {
  // A caller names a server in its code and makes a network call.
  assert.equal(callsServersIn("const base = window.electronAPI?.env?.API_BASE || 'http://127.0.0.1:65000';\nawait fetch(`${base}/pipelines/plan`);"), true);
  assert.equal(callsServersIn("const port = window.BONZAI_SERVER_PORT || 65000;\nconst { data } = await axios.get(`http://localhost:${port}/downloads/list`);"), true);
  assert.equal(callsServersIn("const socket = io(`http://127.0.0.1:${window.BONZAI_SERVER_PORT}`);"), true);
  assert.equal(callsServersIn("await fetch('http://127.0.0.1:3002/health');"), true, 'the model server');
  assert.equal(callsServersIn("// Image generation (via the media server, port 65000)\nawait fetch('https://example.org/prices');"), false, 'named in a comment only');
  assert.equal(callsServersIn("/* port 3002 */\n<!-- Other endpoints (port 65000) -->\nawait fetch('/prices');"), false, 'named in a comment only');
  assert.equal(callsServersIn("export const avatar = (path, port = window.BONZAI_SERVER_PORT || 65000) => `http://localhost:${port}/files/${path}`;"), false, 'writes an address, calls nothing');
  assert.equal(callsServersIn("const stop = '\\u3002', wait = 30020, id = 'a65000';\nawait fetch('https://example.org/prices');"), false, 'a character code or a longer number is not a port');
  assert.equal(callsServersIn("await prefetch('http://127.0.0.1:65000/files/a.png');"), false, 'another function');
  // In the app: the downloader, the plan call agent-team-services reached, Roleplay and the built-in skills call; a
  // module that names a server in comments, one that writes an address, and one that calls elsewhere do not.
  for (const file of ['src/components/skills/SkillDownloader.vue', 'src/services/company/workflowExecution.js', 'src/components/skills/RoleplayChat.vue', 'src/skills/flagship.js', 'src/components/Generative3D.vue'])
    assert.equal(callsServers(file), true, `${file} calls the app's servers`);
  for (const file of ['src/config/web3.config.js', 'src/utils/agentAvatar.js', 'src/utils/roleplayVideo.js', 'src/services/companion.service.js', 'src/i18n/index.js'])
    assert.equal(callsServers(file), false, `${file} calls neither server`);
  // Reached at once, through the main entry, through another page's script, and through a view that imports one.
  const last = (text) => reachesCaller(text)?.at(-1) ?? null;
  assert.equal(last("const { default: Chat } = await import('/src/components/skills/RoleplayChat.vue');"), 'src/components/skills/RoleplayChat.vue');
  assert.equal(last("const { default: Downloader } = await import('/src/components/skills/SkillDownloader.vue');"), 'src/components/skills/SkillDownloader.vue');
  for (const opening of ["await page.goto(url);", "await page.goto(url, { waitUntil: 'load' });", "await page.goto(`${url}/`);", "await page.goto(`${url}/#/company`);", "await page.goto(url + '/');"]) {
    const way = reachesCaller(opening);
    assert.deepEqual([way?.[0], callsServers(way?.at(-1))], ['src/renderer.ts', true], opening);
  }
  // Every test the list of four views held is still held: each of those views leads to a caller.
  for (const view of ['src/App.vue', 'src/components/Company.vue', 'src/components/company/CompanyDashboard.vue', 'src/components/skills/RoleplayChat.vue'])
    assert.equal(callsServers(last(`const { default: View } = await import(\`\${url}/${view}\`);`)), true, `${view} leads to a caller`);
  // An import is followed however it is written: at once, re-exported, or on demand, where a view loaded later is
  // still mounted; and to its file whether or not the import writes the extension.
  assert.deepEqual(specifiersOf("import './a.css';\nimport B from \"./B.vue\";\nexport { c } from './c.js';\nconst D = defineAsyncComponent(() => import('./D.vue'));\nconst e = await import(`./e.js`);"),
    ['./a.css', './B.vue', './c.js', './D.vue', './e.js']);
  assert.deepEqual([onDisk(join(repo, 'src/renderer')), onDisk(join(repo, 'src/i18n')), onDisk(join(repo, 'src/App.vue')), onDisk(join(repo, 'src/no-such-file'))].map((found) => found?.slice(repo.length + 1)),
    ['src/renderer.ts', 'src/i18n/index.js', 'src/App.vue', undefined]);
  // A view that imports a caller reaches it in one step; a page that loads none reaches none.
  const parents = readdirSync(join(repo, 'src/components')).filter((name) => name.endsWith('.vue')).map((name) => `src/components/${name}`)
    .filter((file) => !callsServers(file) && importedBy(file).some(callsServers));
  assert.ok(parents.length >= 5, `views that import a caller (${parents.length})`);
  for (const parent of parents) assert.equal(reachesCaller(`await import('/${parent}');`)?.length, 2, `${parent} imports a caller`);
  for (const apart of ["await page.goto(`${url}/src/assets/tokens.css`);", "await page.goto(new URL('/src/assets/tokens.css', url).href);", "await import('/src/App.vue?vue&type=style&index=0&lang.css');",
    "readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');", "readFileSync(new URL('../src/components/skills/RoleplayChat.vue', import.meta.url), 'utf8');", "await page.goto(dev.url);",
    "await import('/src/components/company/CompanyContextSent.vue');", "await import('/src/components/skills/RoleplayVideoPlayer.vue');", "await import('/src/i18n/index.js');"])
    assert.equal(reachesCaller(apart), null, apart);
  // Loading the helper is not guarding: the browser, or its context, is handed to it.
  assert.equal(guardsServers("import { guardLocalServers } from './helpers/local-servers.mjs';\nconst browser = await guardLocalServers(await chromium.launch());\n"), true);
  assert.equal(guardsServers("import { guardLocalServers } from './helpers/local-servers.mjs';\nconst browser = await chromium.launch();\n"), false, 'imported and never called');
  assert.equal(guardsServers("const browser = await guardLocalServers(await chromium.launch());\n"), false, 'called and never imported');
  assert.equal(guardsServers("test('x', async () => { const { guardLocalServers } = await import('./helpers/local-servers.mjs'); await guardLocalServers(browser); });\n"), false, 'loaded inside a test, after its hooks could count');

  const unguarded = [], covered = [], settled = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.browser.test.mjs'))) {
    const text = readFileSync(join(dir, name), 'utf8'), way = reachesCaller(text);
    if (way) covered.push(name);
    if (owed.includes(name) && (!way || guardsServers(text))) settled.push(`${name}: ${way ? 'guards its browser now' : 'reaches no caller any more'}`);
    const fault = unguardedWay(name, text);
    if (fault) unguarded.push(fault);
  }
  for (const name of owed) if (!existsSync(join(dir, name))) settled.push(`${name}: no such test`);
  assert.ok(covered.length >= 150, `the rule reads the tests that reach a caller (${covered.length})`);
  assert.deepEqual(unguarded, [], "import { guardLocalServers } from './helpers/local-servers.mjs' and guard the browser with it");
  // The list of tests still to guard says only what is true, and gets shorter.
  assert.deepEqual(settled, [], 'take these off test/fixtures/servers-guard-owed.json');
  assert.deepEqual(owed, [...new Set(owed)].sort(), 'the list names each test once, in order');
  assert.ok(owed.length <= OWED_AT_MOST, `the list of tests still to guard never grows (${owed.length} > ${OWED_AT_MOST})`);

  // The test that showed the gap: it mounts AgentTeamServices.vue, which no list of views held, and its page asked the
  // media server for /pipelines/plan. It guards and is owed nothing, so the rule names it the day its guard is taken
  // away, and names a new test that loads a caller's view.
  const services = readFileSync(join(dir, 'agent-team-services.browser.test.mjs'), 'utf8');
  assert.equal(unguardedWay('agent-team-services.browser.test.mjs', services), null);
  const bare = services.replace(/^import [^\n]*\bguardLocalServers\b[^\n]*\n/m, '').replace(/await guardLocalServers\(/g, 'await (');
  const named = unguardedWay('agent-team-services.browser.test.mjs', bare) ?? '';
  assert.match(named, /^agent-team-services\.browser\.test\.mjs: src\/components\/chat\/AgentTeamServices\.vue > /);
  assert.equal(callsServers(named.split(' > ').at(-1)), true, named);
  assert.match(unguardedWay('a-new-view.browser.test.mjs', "await import('/src/components/AgentWorkersPanel.vue');") ?? '', /^a-new-view\.browser\.test\.mjs: src\/components\/AgentWorkersPanel\.vue > src\/services\/company\/workflowExecution\.js$/);
});

// Review 45, harness item 2, and review 48. On a server that had just started, the first two to four browser tests of
// every run timed out at their first page and passed when run again: the server had transformed nothing, and a large
// view asks for more than a thousand modules. And on a server that had reloaded src/i18n/index.js under a test, the
// view read in English and the test failed on its words, with nothing to say why. The shared helper now asks the
// server for what the test names before the test's first line, and refuses a server that reloaded a script the test
// imports (test/helpers/warm-server.mjs).

// A server as a test's page meets it: modules that import each other, one optimized dependency, a script that may be
// served as a reloaded copy.
const served = (state) => ({
  '/src/view.js': () => `import { i18n } from "/src/i18n/index.js${state.t || ''}";\nimport "/src/part.js";\nimport { h } from "/node_modules/.vite/deps/vue.js?v=${state.version}";\nexport * from "/src/more.js";\nconst late = () => import("/src/late.js");`,
  '/src/part.js': () => `import { h } from "/node_modules/.vite/deps/vue.js?v=${state.version}";\nimport "/src/part.css${state.css || ''}";\nimport { tool } from "/src/tool.js${state.tool || ''}";`,
  '/src/more.js': () => 'import x from "./relative.js"; import y from "bare"; export const more = 1;',
  '/src/late.js': () => 'export const late = 1;',
  '/src/tool.js': () => 'export const tool = 1;',
  '/src/part.css': () => 'const css = "a{}"; export default css;',
  '/src/i18n/index.js': () => 'export const i18n = {};',
  '/node_modules/.vite/deps/vue.js': () => 'export const h = 1;',
});
const fakeFetch = (state, log = []) => async (address) => {
  const { pathname } = new URL(address);
  log.push(pathname);
  state.onAsk?.(pathname);
  const body = served(state)[pathname];
  return body ? { ok: true, text: async () => body(), arrayBuffer: async () => new ArrayBuffer(0) } : { ok: false, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) };
};
const SOURCE = `import './helpers/local-host.mjs';\nconst url = process.env.BONZAI_UI_URL;\nawait page.goto(\`\${url}/src/part.css\`);\nawait import('/src/view.js');\nawait import("/src/i18n/index.js?x=1");\nawait import('/src/view.js');\nawait import('/node_modules/.vite/deps/vue.js');`;

test('before a test\'s first page, the server is asked for what the test names and all it imports, until its dependencies keep their version', async () => {
  assert.deepEqual(entriesOf(SOURCE), ['/src/part.css', '/src/view.js', '/src/i18n/index.js'], 'each address under /src once, without its query; nothing else');
  assert.deepEqual(importsOf(served({ version: 'aaa', t: '?t=5' })['/src/view.js']()), ['/src/i18n/index.js?t=5', '/src/part.js', '/node_modules/.vite/deps/vue.js?v=aaa', '/src/more.js', '/src/late.js']);
  // Every module a page would ask for, once each: what the view imports, re-exports and loads later.
  const log = [], state = { version: 'aaa' };
  const seen = await walk('http://[::1]:5199', entriesOf(SOURCE), { fetch: fakeFetch(state, log) });
  assert.deepEqual([...log].sort(), ['/src/i18n/index.js', '/src/late.js', '/src/more.js', '/src/part.css', '/src/part.js', '/src/tool.js', '/src/view.js']);
  assert.deepEqual([seen.modules, seen.versions, seen.reloaded], [7, ['aaa'], []]);
  // A dependency found on the way is optimized a moment later: every module is then served under a new version, and
  // a page loaded meanwhile is reloaded under the test. The walk starts again until the version holds.
  const changing = { version: 'aaa', asked: 0 };
  changing.onAsk = (path) => { if (path === '/src/tool.js' && ++changing.asked === 1) changing.version = 'bbb'; };
  const relog = [];
  const settled = await warm('http://[::1]:5199', entriesOf(SOURCE), { fetch: fakeFetch(changing, relog), wait: async () => {} });
  assert.deepEqual([settled.rounds, settled.settled, settled.versions], [2, true, ['bbb']]);
  assert.equal(relog.filter((path) => path === '/src/late.js').length, 2, 'every module is asked again under the new version');
  assert.ok(relog.includes('/node_modules/.vite/deps/vue.js'), 'a dependency is asked for: the server answers it once its optimizer is idle');
  // A server whose version never holds does not keep the test waiting for ever.
  let clock = 0;
  const restless = { version: 0 };
  restless.onAsk = (path) => { if (path === '/src/view.js') restless.version++; };
  const gaveUp = await warm('http://[::1]:5199', ['/src/view.js'], { fetch: fakeFetch(restless), wait: async () => { clock += 40000; }, now: () => clock, timeout: 90000 });
  assert.deepEqual([gaveUp.settled, gaveUp.rounds], [false, 3]);
  // A test that asks for no server, or whose server does not answer, is left to say so itself.
  const none = [];
  assert.equal(await prepare('http://[::1]:5199', 'x.browser.test.mjs', { fetch: fakeFetch({}, none), read: () => "import test from 'node:test'; await import('/src/view.js');" }), null);
  assert.deepEqual(none, [], 'a test that never reads the address asks nothing of the server');
  assert.equal(await prepare('http://[::1]:5199', 'x.browser.test.mjs', { fetch: async () => { throw new Error('ECONNREFUSED'); }, read: () => SOURCE }), null);
  assert.equal(await prepare('', 'x.browser.test.mjs', { fetch: fakeFetch({}, none), read: () => SOURCE }), null);
});

test('a server that reloaded a script the test imports is refused with that reason, at the start and around each test', async () => {
  const ready = (state) => prepare('http://[::1]:5199', 'x.browser.test.mjs', { fetch: fakeFetch(state), read: () => SOURCE });
  const reason = /^The test server at http:\/\/\[::1\]:5199 has reloaded src\/i18n\/index\.js since it started: src\/view\.js imports a reloaded copy \("\/src\/i18n\/index\.js\?t=…"\), while the test imports the script by its plain address\. The page would hold two copies and the view would read in English\. Restart the test server, then run the test again\.$/;
  await assert.rejects(ready({ version: 'aaa', t: '?t=1765400000000' }), { message: reason });
  await assert.rejects(ready({ version: 'aaa', t: '?import&t=1765400000000' }), { message: reason }, 'however the server writes the copy');
  // A reloaded copy of what the test does not import by its address is one module in the page: nothing is refused.
  // Nor is a style sheet or a component, which hold no state the test shares with the view.
  const fresh = { version: 'aaa', tool: '?t=1765400000000', css: '?t=1765400000000' };
  const check = await ready(fresh);
  assert.equal(typeof check, 'function');
  await check();
  assert.deepEqual(staleScripts(['/src/view.vue', '/src/part.css'], [{ module: '/src/view.vue', by: '/src/app.js' }, { module: '/src/part.css', by: '/src/app.js' }]), []);
  // Saved while the test runs: the check around each test sees it at once.
  fresh.t = '?t=1765400009999';
  await assert.rejects(check(), { message: reason });
  // The check asks for one module, not the whole walk again.
  const asked = [], quiet = { version: 'aaa' };
  const light = await prepare('http://[::1]:5199', 'x.browser.test.mjs', { fetch: fakeFetch(quiet, asked), read: () => SOURCE });
  asked.length = 0;
  await light();
  assert.deepEqual(asked, ['/src/view.js']);
});

test('a browser test meets it through the shared helper: warmed before its first line, refused on a reloaded server', { timeout: 60000 }, async () => {
  const state = { version: 'aaa' }, log = [];
  const pages = served(state);
  const server = createServer((request, answer) => {
    const { pathname, search } = new URL(request.url, 'http://x');
    log.push(pathname + (pathname === '/mark' ? search : ''));
    if (pathname === '/mark') { state.onMark?.(search); answer.end('ok'); return; }
    const body = pages[pathname];
    answer.statusCode = body ? 200 : 404;
    answer.end(body ? body() : '');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const folder = mkdtempSync(join(tmpdir(), 'bonzai-warm-'));
  const file = join(folder, 'probe.browser.test.mjs');
  writeFileSync(file, `import ${JSON.stringify(new URL('./helpers/local-host.mjs', import.meta.url).href)};\nimport test from 'node:test';\nconst url = process.env.BONZAI_UI_URL;\nconst entries = ['/src/view.js', '/src/i18n/index.js'];\n`
    + "await fetch(`${url}/mark?loaded`);\ntest('first', async () => { await fetch(`${url}/mark?first`); });\ntest('second', async () => { await fetch(`${url}/mark?second`); });\n");
  // Any other test that loads the helper (this file does) asks nothing of the server, whatever its source names.
  const other = join(folder, 'probe.test.mjs');
  writeFileSync(other, `import ${JSON.stringify(new URL('./helpers/local-host.mjs', import.meta.url).href)};\nimport test from 'node:test';\nconst url = process.env.BONZAI_UI_URL;\nconst entries = ['/src/view.js', '/src/i18n/index.js'];\n`
    + "test('plain', async () => { await fetch(`${url}/mark?plain`); });\n");
  // Given with a trailing slash, as a person types it. The run is one of its own, not a part of this test's.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = (which = file) => new Promise((done) => {
    const child = spawn(process.execPath, ['--test', which], { env: { ...env, BONZAI_UI_URL: `http://127.0.0.1:${server.address().port}/` } });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; }); child.stderr.on('data', (chunk) => { out += chunk; });
    child.on('close', (code) => done({ code, out }));
  });
  try {
    // A server that has just started.
    const first = await run();
    assert.equal(first.code, 0, first.out);
    const loaded = log.indexOf('/mark?loaded');
    for (const path of ['/src/view.js', '/src/part.js', '/src/tool.js', '/src/more.js', '/src/late.js', '/src/i18n/index.js', '/node_modules/.vite/deps/vue.js'])
      assert.ok(log.indexOf(path) >= 0 && log.indexOf(path) < loaded, `${path} is asked for before the test's first line (${log.join(' ')})`);
    assert.ok(!log.some((path) => path.startsWith('//')), 'the address is read without its trailing slash');
    assert.deepEqual(log.filter((path) => path.startsWith('/mark')), ['/mark?loaded', '/mark?first', '/mark?second']);
    // A server that reloaded the script before the test started: the file fails with the reason, and no test runs.
    log.length = 0; state.t = '?t=1765400000000';
    const plain = await run(other);
    assert.deepEqual([plain.code, log], [0, ['/mark?plain']], plain.out);
    log.length = 0;
    const stale = await run();
    assert.notEqual(stale.code, 0);
    assert.match(stale.out, /has reloaded src\/i18n\/index\.js since it started: src\/view\.js imports a reloaded copy/);
    assert.deepEqual(log.filter((path) => path.startsWith('/mark')), [], 'not one line of the test ran');
    // Saved while the first test runs: that test and the next are refused with the reason, and the next never runs.
    log.length = 0; state.t = '';
    state.onMark = (search) => { if (search === '?first') state.t = '?t=1765400009999'; };
    const during = await run();
    assert.notEqual(during.code, 0);
    assert.equal(during.out.match(/has reloaded src\/i18n\/index\.js since it started/g)?.length >= 2, true, during.out);
    assert.deepEqual(log.filter((path) => path.startsWith('/mark')), ['/mark?loaded', '/mark?first']);
    assert.match(during.out, /fail 2/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
    await new Promise((done) => server.close(done));
  }
});
