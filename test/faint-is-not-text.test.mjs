import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sources(join(dir, entry.name))
  : /\.(vue|css|js|ts|tsx|html)$/.test(entry.name) ? [join(dir, entry.name)] : []);

// --bz-fg-faint falls under 4.5:1 in a dozen themes (1.6:1 in blueprint): it is for rules, dots and disabled borders,
// never for words. Text that must look quiet uses --bz-fg-low, which every theme keeps at 4.5:1. A text colour is a
// `color` declaration, in a style sheet, a style attribute or a style object, given fg-faint directly or through a
// custom property that holds it.
test('no text colour resolves to --bz-fg-faint, the tone kept for what is not text', () => {
  const files = sources(join(root, 'src')).map(file => [relative(root, file), readFileSync(file, 'utf8')]);
  const faint = new Set(['--bz-fg-faint']);
  for (let grew = true; grew;) {
    grew = false;
    for (const [, text] of files) for (const [, name, value] of text.matchAll(/(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*[,)]/g)) {
      if (faint.has(value) && !faint.has(name)) { faint.add(name); grew = true; }
    }
  }
  const found = [];
  for (const [file, text] of files) {
    text.split('\n').forEach((line, index) => {
      for (const [, name] of line.matchAll(/(?<![\w-])color\s*:\s*['"]?\s*var\(\s*(--[\w-]+)/g)) {
        if (faint.has(name)) found.push(`${file}:${index + 1} ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(found, [], 'text coloured with the non-text tone: use --bz-fg-low');
});

test('the guard sees a text colour given fg-faint, directly or through a custom property', () => {
  const declared = 'a { color: var(--bz-fg-faint); } b { border-color: var(--bz-fg-faint); background: var(--bz-fg-faint); }';
  assert.equal([...declared.matchAll(/(?<![\w-])color\s*:\s*['"]?\s*var\(\s*(--[\w-]+)/g)].length, 1, 'borders and fills are not text');
  assert.match(':style="{ color: \'var(--bz-fg-faint)\' }"', /(?<![\w-])color\s*:\s*['"]?\s*var\(\s*--bz-fg-faint/);
  assert.match('--quiet: var(--bz-fg-faint, #666);', /(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*[,)]/);
});
