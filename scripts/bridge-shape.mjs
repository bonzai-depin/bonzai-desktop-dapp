// The desktop bridge's members, read from the preload itself: `a.b` is a function, `a.b=` a plain value.
// The web bridge (src/web) is built from this list, so a member added to the preload can never be
// missing on the web: it is either implemented there or refused with its reason.
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function bridgeShape(root = process.cwd()) {
  const { build } = createRequire(join(resolve(root), 'package.json'))('esbuild');
  const dir = await mkdtemp(join(tmpdir(), 'bonzai-bridge-'));
  const outfile = join(dir, 'preload.mjs');
  const slot = `__bonzaiElectronStub${Date.now()}${Math.random().toString(36).slice(2)}`;
  try {
    await build({
      entryPoints: [join(resolve(root), 'src/preload.js')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
      plugins: [{ name: 'electron-stub', setup(b) {
        b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `module.exports = globalThis[${JSON.stringify(slot)}];`, loader: 'js' }));
      } }],
    });
    const exposed = {};
    globalThis[slot] = {
      contextBridge: { exposeInMainWorld: (name, value) => { exposed[name] = value; } },
      ipcRenderer: { invoke: async () => undefined, send() {}, sendSync() {}, on() {}, once() {}, removeListener() {} },
      webFrame: { executeJavaScript() {} },
    };
    await import(pathToFileURL(outfile).href);
    const walk = (object, prefix = '') => Object.entries(object).flatMap(([key, value]) =>
      typeof value === 'function' ? [prefix + key]
        : value && typeof value === 'object' && !Array.isArray(value) ? walk(value, `${prefix}${key}.`)
          : [`${prefix}${key}=`]);
    if (!exposed.__bonzaiBridge) throw new Error('The preload no longer exposes __bonzaiBridge.');
    return walk(exposed.__bonzaiBridge).sort();
  } finally {
    delete globalThis[slot];
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log((await bridgeShape()).join('\n'));

/**
 * The preload as one ES module for a browser: `electron` is whatever `globalThis[slot]` holds when the
 * module is imported (src/web/main/electron.js). The web runs the desktop's own preload on it, so a
 * bridge member reaches the same channel, with the same arguments, as on the desktop.
 */
export async function preloadModule(root = process.cwd(), slot = '__bonzaiWebElectron') {
  const { build } = createRequire(join(resolve(root), 'package.json'))('esbuild');
  const built = await build({
    entryPoints: [join(resolve(root), 'src/preload.js')], bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'error',
    define: { 'process.platform': '"web"', 'process.arch': '""', 'process.env': '{}', 'process.versions': '{}', 'process.argv': '[]' },
    plugins: [{ name: 'electron-global', setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `module.exports = globalThis[${JSON.stringify(slot)}];`, loader: 'js' }));
    } }],
  });
  return built.outputFiles[0].text;
}
