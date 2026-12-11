import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'node:test';
import { init, parse } from 'es-module-lexer';

// A stand-in for one of the app's modules in a browser test, with every export the module has, read from its source
// with the parser Vite uses: the test's own stand-ins where it gives them, and for each of the rest a function that
// says it was not stood in for. An export added to the module is never missing from its stand-in, where it would stop
// the page loading ("does not provide an export named …") in whichever run first loads a module that imports it.
//
// What a module exports through `export * from` is read from the module it names, so a stand-in for one
// that gathers others has all their names; a stand-in the test gives for a name the module does not export is a typo
// or a stale test, and fails as the stand-in is made; and a call to an export the test did not stand in for is
// recorded, and fails the test when it ends, even where the code under test caught the error it threw.
const ROOT = new URL('../../', import.meta.url);

const fileOf = (path) => (path instanceof URL ? path : new URL(path, ROOT));
async function readFirst(candidates) {
  for (const url of candidates) {
    try { return { url, source: await readFile(url, 'utf8') }; } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error; }
  }
  return null;
}
// The module a re-export names: a path beside the module, as Vite resolves one without its extension too, or a package.
async function resolveFrom(specifier, from) {
  if (/^\.{1,2}\//.test(specifier) || specifier.startsWith('/')) {
    const base = specifier.startsWith('/') ? new URL(`.${specifier}`, ROOT) : new URL(specifier, from);
    const found = await readFirst([base, new URL(`${base.href}.js`), new URL(`${base.href}.mjs`), new URL(`${base.href}/index.js`)]);
    if (found) return found;
  } else {
    try { const found = await readFirst([new URL(import.meta.resolve(specifier))]); if (found) return found; } catch { /* said below */ }
  }
  throw new Error(`${fileURLToPath(from)}: cannot find the module it re-exports from, ${specifier}`);
}
async function namesOf(url, source, seen) {
  if (seen.has(url.href)) return [];
  seen.add(url.href);
  await init;
  const [imports, exports] = parse(source);
  const names = exports.map((entry) => entry.n);
  for (const entry of imports) {
    if (entry.d !== -1 || !entry.n) continue;
    // `export * from`: every name the other module exports, but its default; `export * as ns from` is one name, `ns`.
    if (!/^export\s*\*\s*from\b/.test(source.slice(entry.ss, entry.se))) continue;
    const target = await resolveFrom(entry.n, url);
    names.push(...(await namesOf(target.url, target.source, seen)).filter((name) => name !== 'default'));
  }
  return [...new Set(names)];
}

/** The names a module exports, read from its source, with what it re-exports from others. */
export async function moduleExports(path) {
  const url = fileOf(path);
  return namesOf(url, await readFile(url, 'utf8'), new Set());
}

// Whether the module's own default is a function: one it declares as `export default function`, `class` or an arrow,
// or a name it exports as its default that it declares as a function, a class or an arrow. A default it re-exports
// from another module, or any other value, is not read.
function defaultIsFunction(source) {
  if (/export\s+default\s+(?:async\s+)?(?:function|class)\b/.test(source)) return true;
  if (/export\s+default\s+(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(source)) return true;
  const named = source.match(/export\s+default\s+([A-Za-z_$][\w$]*)\s*(?:;|\n|$)/)?.[1]
    || source.match(/export\s*\{[^}]*?\b([A-Za-z_$][\w$]*)\s+as\s+default\b[^}]*\}(?!\s*from)/)?.[1];
  if (!named) return false;
  const name = named.replace(/\$/g, '\\$');
  return new RegExp(`(?:function\\*?|class)\\s+${name}\\b|(?:const|let|var)\\s+${name}\\s*=\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)`).test(source);
}

export async function moduleStub(path, body) {
  await init;
  const exported = await moduleExports(path);
  const given = parse(body)[1].map((entry) => entry.n);
  const unknown = given.filter((name) => !exported.includes(name));
  if (unknown.length) throw new Error(`${path} does not export ${unknown.join(', ')}: the test stands in for what the module does not have`);
  const rest = exported.filter((name) => !given.includes(name));
  // A call is kept on the page (__moduleStubMisses) and reported to the test (__moduleStubMiss), then refused.
  const refused = (name) => `{
  const miss = ${JSON.stringify({ path, name })};
  (globalThis.__moduleStubMisses ||= []).push(miss);
  try { globalThis.__moduleStubMiss?.(miss.path, miss.name); } catch {}
  throw new Error(${JSON.stringify(`${path}: ${name} is not stood in for in this test`)});
}`;
  // A default that is a function is one that refuses the call, as a named export is; any other default is undefined.
  const callable = rest.includes('default') && defaultIsFunction(await readFile(fileOf(path), 'utf8'));
  return [body, ...rest.map((name) => name !== 'default' ? `export const ${name} = () => ${refused(name)};`
    : callable ? `export default function () ${refused(name)}` : 'export default undefined;')].join('\n');
}

// The calls to exports no test stood in for, reported by the pages that made them, until the test that made them ends.
const misses = [];
const watched = new WeakSet();
/** Serves the stand-in for `path` to the page, and reports to this test each call to an export it did not stand in for. */
export async function routeModuleStub(page, path, body) {
  const stub = await moduleStub(path, body);
  if (!watched.has(page)) {
    watched.add(page);
    await page.exposeBinding('__moduleStubMiss', (_source, missPath, name) => { misses.push(`${missPath}: ${name}`); });
  }
  await page.route(`**/${path}*`, (route) => route.fulfill({ contentType: 'application/javascript', body: stub }));
  return stub;
}
afterEach(() => {
  if (!misses.length) return;
  const said = misses.splice(0);
  throw new Error(`exports called that this test did not stand in for: ${[...new Set(said)].join('; ')}`);
});

