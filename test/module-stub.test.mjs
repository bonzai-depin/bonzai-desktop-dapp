import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { moduleExports, moduleStub } from './helpers/module-stub.mjs';

// The stand-in a browser test serves for one of the app's modules (test/helpers/module-stub.mjs). It
// has every name the module exports, those it gathers with `export * from` included; a stand-in for a name the module
// does not have fails as it is made; and a call to an export no test stood in for fails the test that made it, even
// where the code under test caught the error.
const DIR = 'test/fixtures/module-stub';

test('a module\'s names include what it gathers from others, followed through folders and cycles, without their defaults', async () => {
  assert.deepEqual((await moduleExports(`${DIR}/gather.js`)).sort(), ['Deep', 'default', 'fromParts', 'ns', 'own', 'renamed', 'shared']);
  // parts.js re-exports gather.js, which re-exports parts.js: each is read once.
  assert.deepEqual((await moduleExports(`${DIR}/parts.js`)).sort(), ['Deep', 'default', 'fromParts', 'ns', 'own', 'renamed', 'shared']);
  await assert.rejects(moduleExports(`${DIR}/broken.js`), /cannot find the module it re-exports from, \.\/nowhere\.js/);
  // The app's own: the database schema's index exports nothing itself, and every table through `export * from`.
  assert.ok((await moduleExports('src/main/db/schema/index.js')).includes('auditEntries'));
});

test('a stand-in has every name the module exports, and one the module does not have fails as it is made', async () => {
  const stub = await moduleStub(`${DIR}/gather.js`, 'export const own = 9;');
  for (const name of ['Deep', 'fromParts', 'ns', 'renamed', 'shared']) assert.match(stub, new RegExp(`export const ${name} = `), name);
  assert.match(stub, /export default undefined;/);
  assert.equal(stub.match(/export const own\b/g).length, 1, 'the test\'s own stand-in, once');
  await assert.rejects(moduleStub(`${DIR}/gather.js`, 'export const fromPart = 1;'), /gather\.js does not export fromPart/);
});

test('a default the module declares as a function is stood in for by one that refuses the call; any other is undefined', async () => {
  // Code that calls a default no test stood in for is told so and the test fails, as for a named export, instead of
  // a TypeError about undefined that the code under test may catch and hide.
  for (const file of ['callable.js', 'inline.js']) {
    const stub = await import(`data:text/javascript,${encodeURIComponent(await moduleStub(`${DIR}/${file}`, ''))}`);
    globalThis.__moduleStubMisses = [];
    assert.equal(typeof stub.default, 'function', file);
    assert.throws(() => stub.default(), new RegExp(`${file.replace('.', '\\.')}: default is not stood in for in this test`));
    assert.deepEqual(globalThis.__moduleStubMisses, [{ path: `${DIR}/${file}`, name: 'default' }]);
  }
  delete globalThis.__moduleStubMisses;
  // A number, and a default re-exported from another module: what it is is not read, so it stays undefined.
  assert.match(await moduleStub(`${DIR}/parts.js`, ''), /export default undefined;/);
  assert.match(await moduleStub(`${DIR}/gather.js`, ''), /export default undefined;/);
});

test('a call to an export not stood in for is refused, and kept even when the caller catches it', async () => {
  const parts = await import(`data:text/javascript,${encodeURIComponent(await moduleStub(`${DIR}/parts.js`, 'export const fromParts = 2;'))}`);
  assert.equal(parts.fromParts, 2);
  globalThis.__moduleStubMisses = [];
  try { parts.shared(); } catch { /* the code under test may swallow it */ }
  assert.throws(() => parts.Deep(), /parts\.js: Deep is not stood in for in this test/);
  assert.deepEqual(globalThis.__moduleStubMisses, [{ path: `${DIR}/parts.js`, name: 'shared' }, { path: `${DIR}/parts.js`, name: 'Deep' }]);
  delete globalThis.__moduleStubMisses;
});

test('the test that made such a call fails when it ends, and only that test', () => {
  // A run of its own: without the variable node sets inside a test, which would make it skip the file.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', `${DIR}/swallowed.fixture.mjs`], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', env });
  const said = run.stdout + run.stderr;
  assert.notEqual(run.status, 0, said);
  assert.match(said, /exports called that this test did not stand in for: test\/fixtures\/module-stub\/parts\.js: shared/);
  assert.match(said, /ℹ pass 1\b/);
  assert.match(said, /ℹ fail 1\b/);
});

test('every browser test serves its stand-ins through the helper, so each one\'s calls are checked', () => {
  const dir = new URL('./', import.meta.url);
  const own = readdirSync(dir).filter((name) => name.endsWith('.mjs') && name !== 'module-stub.test.mjs')
    .filter((name) => /import\s*\{[^}]*\bmoduleStub\b[^}]*\}\s*from\s*['"]\.\/helpers\/module-stub\.mjs['"]/.test(readFileSync(new URL(name, dir), 'utf8')));
  assert.deepEqual(own, [], 'routeModuleStub serves the stand-in and checks its calls; moduleStub with a route of its own checks none');
});
