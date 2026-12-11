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

// The app's own servers. A test that mounts the whole app, the company workspace or the Roleplay view makes the calls
// the app makes, to the media server (65000) and the local model server (3002), and the owner may be running BonzAI
// while tests run: a call that went through would read or change their models, history and running work. Such a test
// guards its browser with helpers/local-servers.mjs, so every call is answered by the test or refused by name.
// Which tests those are is read from what each loads in its page and everything that imports, never from its name:
// the main entry when it opens the server's root, another page's script, each address under /src it imports, and from
// there every import on disk, static or on demand, until App.vue, Company.vue, CompanyDashboard.vue or
// RoleplayChat.vue is reached. Reading a view's source from disk, or importing only its style sheet, mounts nothing.
const repo = join(dir, '..');
const GUARDED_VIEWS = ['src/App.vue', 'src/components/Company.vue', 'src/components/company/CompanyDashboard.vue', 'src/components/skills/RoleplayChat.vue'];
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
const opensRoot = (text) => /\.goto\(\s*(?:url|`\$\{url\}\/?(?:[#?][^`]*)?`|url\s*\+\s*["'`]\/?(?:[#?][^"'`]*)?["'`])\s*[,)]/.test(text);
/** What a test loads in its page: the scripts of the pages it opens and the addresses under /src it names. */
function loadedInPage(text) {
  const out = new Set();
  for (const [, address, style] of text.matchAll(/(?<=["'`}])(\/src\/[\w@./-]+\.(?:vue|m?js|ts))(?![\w.-])(\?vue&type=style)?/g)) if (!style && existsSync(join(repo, address))) out.add(address.slice(1));
  const pages = [...(opensRoot(text) ? ['index.html'] : []), ...[...text.matchAll(/\$\{url\}\/([\w.-]+\.html)/g)].map((m) => m[1]).filter((page) => existsSync(join(repo, page)))];
  for (const page of pages) for (const [, script] of readFileSync(join(repo, page), 'utf8').matchAll(/src=["'](\/src\/[^"']+)["']/g)) out.add(script.slice(1));
  return [...out];
}
/** The imports that lead from what a test loads to a guarded view, or null where its tree reaches none. */
function reachesGuardedView(text) {
  const seen = new Set(), queue = loadedInPage(text), via = new Map();
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (GUARDED_VIEWS.includes(file)) { const path = [file]; while (via.has(path[0])) path.unshift(via.get(path[0])); return path; }
    for (const next of importedBy(file)) if (!seen.has(next)) { if (!via.has(next)) via.set(next, file); queue.push(next); }
  }
  return null;
}
const guardsServers = (text) => /^import [^;\n]*\bguardLocalServers\b[^;\n]*["']\.\/helpers\/local-servers\.mjs["']/m.test(text) && /\bguardLocalServers\(/.test(text.replace(/^import [^\n]*\n/gm, ''));

test('a browser test whose page reaches the app, the company workspace or Roleplay answers or refuses every call to the app\'s own servers', () => {
  for (const view of GUARDED_VIEWS) assert.ok(existsSync(join(repo, view)), `${view} is where the rule looks for it`);
  // Reached at once, through the main entry, through another page's script, and through a view that imports one.
  const last = (text) => reachesGuardedView(text)?.at(-1) ?? null;
  assert.equal(last("const { default: Dashboard } = await import('/src/components/company/CompanyDashboard.vue');"), 'src/components/company/CompanyDashboard.vue');
  assert.equal(last("const { default: Chat } = await import('/src/components/skills/RoleplayChat.vue');"), 'src/components/skills/RoleplayChat.vue');
  for (const opening of ["await page.goto(url);", "await page.goto(url, { waitUntil: 'load' });", "await page.goto(`${url}/`);", "await page.goto(`${url}/#/company`);", "await page.goto(url + '/');"])
    assert.deepEqual(reachesGuardedView(opening)?.slice(0, 2), ['src/renderer.ts', 'src/App.vue'], opening);
  assert.equal(last("const { default: App } = await import('/src/App.vue');"), 'src/App.vue');
  const through = reachesGuardedView("const { default: Company } = await import(`${url}/src/components/Company.vue`);");
  assert.deepEqual(through, ['src/components/Company.vue']);
  // An import is followed however it is written: at once, re-exported, or on demand, where a view loaded later is
  // still mounted; and to its file whether or not the import writes the extension.
  assert.deepEqual(specifiersOf("import './a.css';\nimport B from \"./B.vue\";\nexport { c } from './c.js';\nconst D = defineAsyncComponent(() => import('./D.vue'));\nconst e = await import(`./e.js`);"),
    ['./a.css', './B.vue', './c.js', './D.vue', './e.js']);
  assert.deepEqual([onDisk(join(repo, 'src/renderer')), onDisk(join(repo, 'src/i18n')), onDisk(join(repo, 'src/App.vue')), onDisk(join(repo, 'src/no-such-file'))].map((found) => found?.slice(repo.length + 1)),
    ['src/renderer.ts', 'src/i18n/index.js', 'src/App.vue', undefined]);
  // A view of the workspace that imports the dashboard or the chat reaches it; one that imports none does not.
  const parents = readdirSync(join(repo, 'src/components')).filter((name) => name.endsWith('.vue')).map((name) => `src/components/${name}`)
    .filter((file) => !GUARDED_VIEWS.includes(file) && importedBy(file).some((next) => GUARDED_VIEWS.includes(next)));
  for (const parent of parents) assert.ok(reachesGuardedView(`await import('/${parent}');`)?.length === 2, `${parent} imports a guarded view`);
  for (const apart of ["await page.goto(`${url}/src/assets/tokens.css`);", "await page.goto(new URL('/src/assets/tokens.css', url).href);", "await import('/src/App.vue?vue&type=style&index=0&lang.css');",
    "readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');", "readFileSync(new URL('../src/components/skills/RoleplayChat.vue', import.meta.url), 'utf8');", "await page.goto(dev.url);",
    "await import('/src/components/company/CompanyContextSent.vue');", "await import('/src/components/skills/RoleplayVideoPlayer.vue');", "await import('/src/i18n/index.js');"])
    assert.equal(reachesGuardedView(apart), null, apart);
  // Loading the helper is not guarding: the browser, or its context, is handed to it.
  assert.equal(guardsServers("import { guardLocalServers } from './helpers/local-servers.mjs';\nconst browser = await guardLocalServers(await chromium.launch());\n"), true);
  assert.equal(guardsServers("import { guardLocalServers } from './helpers/local-servers.mjs';\nconst browser = await chromium.launch();\n"), false, 'imported and never called');
  assert.equal(guardsServers("const browser = await guardLocalServers(await chromium.launch());\n"), false, 'called and never imported');
  assert.equal(guardsServers("test('x', async () => { const { guardLocalServers } = await import('./helpers/local-servers.mjs'); await guardLocalServers(browser); });\n"), false, 'loaded inside a test, after its hooks could count');

  const unguarded = [], covered = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.browser.test.mjs'))) {
    const text = readFileSync(join(dir, name), 'utf8'), path = reachesGuardedView(text);
    if (!path) continue;
    covered.push(name);
    if (!guardsServers(text)) unguarded.push(`${name}: ${path.join(' > ')}`);
  }
  assert.ok(covered.length >= 40, `the rule reads the tests that reach those views (${covered.length})`);
  assert.deepEqual(unguarded, [], "import { guardLocalServers } from './helpers/local-servers.mjs' and guard the browser with it");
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
