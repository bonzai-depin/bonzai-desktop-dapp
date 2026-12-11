// What a browser test asks of its dev server before its first page (review 45, harness item 2).
//
// A server that has just started has transformed nothing: the first page of a large view asks it for hundreds of
// modules at once, and the test's ten seconds run out before the view is drawn. The first two to four browser tests
// of every run timed out, and passed when run again. And a dependency found on the way is optimized while the page
// loads, which reloads the page under the test.
//
// So, once per test process, the modules the test's own source names are asked for as a page would ask (each module,
// then what it imports), until the version of the optimized dependencies the server serves stops changing.
//
// The same walk tells a server that is no longer the one that started (review 48). When a source file is saved
// while the server is up, the modules that import it are served a reloaded copy ("/src/i18n/index.js?t=…"), while the
// test imports the script by its plain address: the page then holds two copies, the view reads the locale of one and
// the test sets the other, and the view reads in English. The test is refused with that reason instead.
import { readFileSync } from "node:fs";

const SCRIPT = /\.(?:m?js|ts)$/;

/** The addresses under /src a test's own source names: what its pages load first. */
export function entriesOf(source) {
  // Written whole ('/src/x.vue', href="/src/x.css") or after the server's address (`${url}/src/x.css`).
  return [...new Set([...String(source).matchAll(/(?<=["'`}])(\/src\/[\w@./-]+\.(?:vue|m?js|ts|css))(?![\w.-])/g)].map((m) => m[1]))];
}

/** What a served module imports from its own server: static, re-exported and dynamic, as the server wrote them. */
export function importsOf(code) {
  const out = new Set();
  for (const m of String(code).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\/[^"'\s]+)["']/g)) out.add(m[1]);
  return [...out];
}

const plain = (address) => address.split("?")[0];
const reloadedCopy = (address) => /[?&]t=\d+/.test(address);
const dependency = (address) => address.match(/^\/node_modules\/\.vite\/deps\/[^?]+\?v=([0-9a-f]+)/);

/**
 * Asks the server for each entry and, unless `follow` is false, for everything it imports, as a page would.
 * @returns {{ modules: number, versions: string[], dependencies: string[], carriers: string[], reloaded: Array<{ module: string, by: string }>, importers: Map<string, string> }}
 *   versions: the versions of the optimized dependencies the modules import; carriers: the modules that import one;
 *   reloaded: the modules served as a reloaded copy, and a module that imports each; importers: for each module, one
 *   module that imports it.
 */
export async function walk(url, entries, { fetch = globalThis.fetch, follow = true, limit = 4000, parallel = 24 } = {}) {
  const seen = new Set(entries), queue = [...entries], versions = new Set(), dependencies = new Set(), carriers = [], reloaded = [], importers = new Map();
  let modules = 0;
  const one = async (address) => {
    let code;
    try {
      const answer = await fetch(new URL(address, url));
      if (!answer.ok) return;
      code = await answer.text();
    } catch { return; }
    modules++;
    let carries = false;
    for (const spec of importsOf(code)) {
      const hit = dependency(spec);
      if (hit) { versions.add(hit[1]); dependencies.add(spec); carries = true; continue; }
      if (!importers.has(plain(spec))) importers.set(plain(spec), address);
      if (reloadedCopy(spec)) reloaded.push({ module: plain(spec), by: plain(address) });
      // Each address once, as the server wrote it: a page asks for "x.js?t=…" and for "x.js" as two modules.
      if (follow && spec.startsWith("/src/") && !seen.has(spec) && seen.size < limit) { seen.add(spec); queue.push(spec); }
    }
    if (carries) carriers.push(address);
  };
  while (queue.length) await Promise.all(queue.splice(0, parallel).map(one));
  return { modules, versions: [...versions].sort(), dependencies: [...dependencies], carriers, reloaded, importers };
}

/** The scripts a test imports by their plain address that the modules under it import as a reloaded copy. */
export function staleScripts(entries, reloaded) {
  const named = new Set(entries.filter((entry) => SCRIPT.test(entry)));
  const out = new Map();
  for (const r of reloaded) if (named.has(r.module) && !out.has(r.module)) out.set(r.module, r.by);
  return [...out].map(([module, by]) => ({ module, by }));
}

/** Why a test cannot be trusted on a server that reloaded a script it imports. */
export function staleReason(url, stale) {
  const first = stale[0];
  return `The test server at ${url} has reloaded ${stale.map((s) => s.module.replace(/^\//, "")).join(", ")} since it started: ${first.by.replace(/^\//, "")} imports a reloaded copy `
    + `("${first.module}?t=…"), while the test imports the script by its plain address. The page would hold two copies and the view would read in English. Restart the test server, then run the test again.`;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Walks the entries, then waits until the server's optimized dependencies keep their version: a dependency found on the
 * way is optimized a moment later, and every module is then served again under the new version.
 * @returns {{ rounds: number, ms: number, settled: boolean, modules: number, versions: string[], reloaded: Array, importers: Map }}
 */
export async function warm(url, entries, { fetch = globalThis.fetch, timeout = 90000, pause = 150, now = Date.now, wait = sleep } = {}) {
  const started = now();
  for (let rounds = 1; ; rounds++) {
    const seen = await walk(url, entries, { fetch });
    if (!seen.modules || !seen.carriers.length) return { rounds, ms: now() - started, settled: true, ...seen };
    // An optimized dependency is answered once the optimizer is idle: asking for one waits for a run under way.
    await Promise.resolve().then(() => fetch(new URL(seen.dependencies[0], url))).then((answer) => answer.arrayBuffer()).catch(() => {});
    // Longer than the server waits before it optimizes a dependency it has just found.
    await wait(pause);
    const again = await walk(url, seen.carriers.slice(0, 4), { fetch, follow: false });
    const settled = again.versions.length > 0 && again.versions.every((version) => seen.versions.includes(version));
    if (settled || now() - started > timeout) return { rounds, ms: now() - started, settled, ...seen };
  }
}

/**
 * Before a browser test's first line: warms the server for what the test names, and refuses a server that reloaded a
 * script the test imports. Returns the check to run again around each test, or null when the test asks for no server.
 */
export async function prepare(url, testFile, { fetch = globalThis.fetch, read = (file) => readFileSync(file, "utf8") } = {}) {
  let source;
  try { source = read(testFile); } catch { return null; }
  // A test that brings its own server has nothing to ask of this one.
  if (!url || !/BONZAI_UI_URL/.test(source)) return null;
  const entries = entriesOf(source);
  if (!entries.length) return null;
  const warmed = await warm(url, entries, { fetch });
  // No server answers: the test says so itself, as it did.
  if (!warmed.modules) return null;
  const scripts = entries.filter((entry) => SCRIPT.test(entry));
  const refuse = (reloaded) => { const stale = staleScripts(entries, reloaded); if (stale.length) throw new Error(staleReason(url, stale)); };
  refuse(warmed.reloaded);
  // Around each test, one module that imports each script is asked again: a save during the run is seen at once.
  const watched = [...new Set(scripts.map((script) => warmed.importers.get(script)).filter(Boolean))];
  const check = async () => {
    const reloaded = [];
    await Promise.all(watched.map(async (address) => {
      try {
        const answer = await fetch(new URL(address, url));
        if (!answer.ok) return;
        for (const spec of importsOf(await answer.text())) if (reloadedCopy(spec)) reloaded.push({ module: plain(spec), by: plain(address) });
      } catch { /* a server that stopped is the test's own failure to tell */ }
    }));
    refuse(reloaded);
  };
  return Object.assign(check, { warmed });
}
