import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

// A browser test that imports an optimized dependency without the version its Vite server serves loads a second
// copy: a view mounted with that Vue keeps reactivity the test never sees, and passes for the wrong reason.
// Every such import carries ?v=, from servedDepsVersion (test/helpers/served-deps.mjs).
test('every optimized dependency a test imports is the copy its server serves', () => {
  const folder = new URL('./', import.meta.url);
  const unversioned = fs.readdirSync(folder).filter(name => name.endsWith('.mjs')).flatMap(name =>
    fs.readFileSync(new URL(name, folder), 'utf8').split('\n').flatMap((line, index) =>
      [...line.matchAll(/\/node_modules\/\.vite\/deps\/[\w.-]+\.js(?!\?v=)/g)].map(() => `${name}:${index + 1}`)));
  assert.deepEqual(unversioned, []);
});
