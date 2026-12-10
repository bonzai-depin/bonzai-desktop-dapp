import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// BonzAI is local-first: the window draws from what the app carries. Bulma once came from a CDN at startup, so an
// offline window lost its modal and its form layout, and every launch told a third party the app was open. The pages
// the renderer builds from, and every stylesheet they pull in, name no other origin.
const root = new URL('..', import.meta.url).pathname;
const ENTRIES = ['index.html', 'company-runtime.html', 'worker-3d-runtime.html'];
const remote = /\b(?:https?:)?\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\])[a-z0-9.-]+\.[a-z]{2,}/i;

function files(dir, keep) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'obliteratus' ? [] : files(path, keep);
    return keep(name) ? [path] : [];
  });
}

test('the renderer pages load no script, stylesheet or font from another origin', () => {
  const builtFrom = readFileSync(join(root, 'vite.renderer.config.ts'), 'utf8');
  for (const entry of ENTRIES) {
    assert.ok(builtFrom.includes(`'${entry}'`), `${entry} is no longer a renderer entry: update this list`);
    const page = readFileSync(join(root, entry), 'utf8');
    const loads = [...page.matchAll(/<(?:link|script|img|iframe)\b[^>]*\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
    assert.deepEqual(loads.filter(address => remote.test(address)), [], `${entry} loads from another origin`);
  }
});

test('no stylesheet imports a sheet or draws a font or picture from another origin', () => {
  const found = [];
  for (const path of files(join(root, 'src'), name => /\.(css|vue)$/.test(name))) {
    const text = readFileSync(path, 'utf8');
    // Only what a stylesheet fetches: a Vue file's styles, not the links its template shows.
    const styles = path.endsWith('.vue') ? [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n') : text;
    for (const m of styles.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)|url\(\s*["']?([^"')\s]+)/g)) {
      const address = m[1] || m[2];
      if (remote.test(address)) found.push(`${relative(root, path)}: ${address}`);
    }
  }
  assert.deepEqual(found, []);
});

test('the views still have the layout and controls they were built on, from the app itself', () => {
  const renderer = readFileSync(join(root, 'src/renderer.ts'), 'utf8');
  const compat = renderer.indexOf('import "./assets/bulma-compat.css"');
  assert.ok(compat > -1, 'renderer.ts imports the compat sheet');
  // Before the app's own styles, which refine it: buttons.css and fields.css build on its .button and .select.
  assert.ok(compat < renderer.indexOf('import App from'), 'the compat sheet comes before the app');
  const sheet = readFileSync(join(root, 'src/assets/bulma-compat.css'), 'utf8');
  for (const rule of ['.modal.is-active', '.columns', '.select select', '.button', '.field', '.tag', '.notification']) {
    assert.ok(sheet.includes(rule), `compat keeps ${rule}`);
  }
  // Written for this app, from its tokens: no colour of Bulma's own.
  assert.doesNotMatch(sheet.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
});
