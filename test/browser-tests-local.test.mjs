import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL_HOSTS, isLocalHost } from './helpers/local-host.mjs';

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
