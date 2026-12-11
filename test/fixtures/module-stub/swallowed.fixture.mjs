// Run by test/module-stub.test.mjs in its own process: the first test calls an export it did not stand in for and
// catches the error, as code under test might; the helper fails that test when it ends, and only that one.
import test from 'node:test';
import { routeModuleStub } from '../../helpers/module-stub.mjs';

// A page, stood in for: the binding the helper exposes, and the route it adds.
const page = () => { const fake = { bindings: {}, routes: [] }; fake.exposeBinding = async (name, fn) => { fake.bindings[name] = fn; }; fake.route = async (glob) => { fake.routes.push(glob); }; return fake; };
const load = async (fake, stub) => {
  globalThis.__moduleStubMiss = (...args) => fake.bindings.__moduleStubMiss({}, ...args);
  return import(`data:text/javascript,${encodeURIComponent(stub)}`);
};

test('a call it did not stand in for, caught by the code under test', async () => {
  const fake = page();
  const parts = await load(fake, await routeModuleStub(fake, 'test/fixtures/module-stub/parts.js', 'export const fromParts = 2;'));
  try { parts.shared(); } catch { /* swallowed */ }
});

test('only what it stood in for', async () => {
  const fake = page();
  const parts = await load(fake, await routeModuleStub(fake, 'test/fixtures/module-stub/parts.js', 'export const fromParts = 2; export const shared = () => "stood in";'));
  if (parts.shared() !== 'stood in') throw new Error('not the stand-in');
});
