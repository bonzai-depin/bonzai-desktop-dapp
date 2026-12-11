import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LOCAL_HOSTS, isLocalHost, cleanAddress } from './helpers/local-host.mjs';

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

test('a browser test that uses a shared helper loads it at its top, where the address is read', () => {
  const late = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.browser.test.mjs'))) {
    const text = readFileSync(join(dir, name), 'utf8');
    if (!/BONZAI_UI_URL/.test(text)) continue;
    // Loaded only inside a test's body, the helper cleans the address after the test has already read it.
    if (/await import\(\s*["']\.\/helpers\/(?:local-host|served-deps)\.mjs["']\s*\)/.test(text) && !/^import [^;]*["']\.\/helpers\/(?:local-host|served-deps)\.mjs["']/m.test(text)) late.push(name);
  }
  assert.deepEqual(late, [], 'import the helper at the top of the file');
});

