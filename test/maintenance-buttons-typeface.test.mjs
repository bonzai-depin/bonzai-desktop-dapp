// A button draws in the browser's own typeface unless a style gives it one. The shared button classes do; a button
// a maintenance view styles by itself must too, in its own style: a row of the settings, a tab, a tile is read as
// part of the product, not as a system control, wherever the view is shown (the app, a printed page, a test page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from '@vue/compiler-sfc';

const dir = new URL('../src/components/company/', import.meta.url);
// The maintenance team's views, by the names the folder gives them.
const MAINTENANCE = /^(Company(Gmao|Maintenance|Casework|DutyHours|FieldCapture|RefrigerantYear|Technician)|Gmao|Maintenance|SecondStep)/;
export const views = () => readdirSync(dir).filter((name) => name.endsWith('.vue') && MAINTENANCE.test(name));
const SHARED = /^(bz-btn|bz-chip|bz-link|bz-icon-btn)/;

// The style's rules that name a typeface, each selector as its compounds from the outermost to the button. Only a
// compound made of a tag and classes is read; anything else (a state, :is(), an attribute, an id) is not taken as
// reaching a button, so a rule this check cannot read never excuses one.
const compound = (text) => (/^(?:[a-z][\w-]*)?(?:\.[\w-]+)*$/i.test(text) && text
  ? { tag: (text.match(/^[a-z][\w-]*/i) || [''])[0].toLowerCase(), classes: [...text.matchAll(/\.([\w-]+)/g)].map((m) => m[1]) } : null);
const list = (selectors) => { const out = []; let depth = 0, from = 0; [...selectors].forEach((ch, i) => { if (ch === '(') depth += 1; else if (ch === ')') depth -= 1; else if (ch === ',' && !depth) { out.push(selectors.slice(from, i)); from = i + 1; } }); return [...out, selectors.slice(from)]; };
export function typefaceRules(css) {
  const rules = [];
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|;|\s)font(-family)?\s*:[^;]*(var\(--bz-font-(ui|body|display)\)|inherit)/.test(body)) continue;
    for (const selector of list(selectors)) {
      const parts = selector.trim().replace(/\s*[>+~]\s*/g, ' ').split(/\s+/).filter(Boolean).map(compound);
      if (parts.length && parts.every(Boolean)) rules.push(parts);
    }
  }
  return rules;
}
const fits = (part, node) => (!part.tag || part.tag === node.tag) && part.classes.every((c) => node.classes.includes(c));
const reaches = (rule, node, above) => {
  if (!fits(rule.at(-1), node)) return false;
  let at = above.length - 1;
  for (let i = rule.length - 2; i >= 0; i -= 1) {
    while (at >= 0 && !fits(rule[i], above[at])) at -= 1;
    if (at < 0) return false;
    at -= 1;
  }
  return true;
};
// Every <button> of a template that carries no shared button class and that no typeface rule of its own view reaches.
export function untyped(source, name = 'view.vue', sheet = () => '') {
  const { descriptor } = parse(source, { filename: name });
  // A view's style is its own block and the sheets its script brings in beside it.
  const brought = [...(descriptor.scriptSetup?.content ?? descriptor.script?.content ?? '').matchAll(/^import\s+["'](\.\/[\w.-]+\.css)["']/gm)].map((m) => sheet(m[1]));
  const rules = typefaceRules([...descriptor.styles.map((s) => s.content), ...brought].join('\n')), found = [];
  const walk = (node, above) => {
    if (node.type !== 1) { (node.children || node.branches || []).forEach?.((child) => walk(child, above)); return; }
    const named = node.props.find((p) => p.type === 6 && p.name === 'class')?.value?.content ?? '';
    const here = { tag: node.tag.toLowerCase(), classes: named.split(/\s+/).filter(Boolean) };
    if (here.tag === 'button' && !here.classes.some((c) => SHARED.test(c)) && !rules.some((rule) => reaches(rule, here, above)))
      found.push(`${name}:${node.loc.start.line} <button${named ? ` class="${named}"` : ''}>`);
    node.children.forEach((child) => walk(child, [...above, here]));
  };
  descriptor.template?.ast?.children.forEach((child) => walk(child, []));
  return found;
}

test('every button a maintenance view styles by itself is given the product typeface by that view', () => {
  const names = views();
  assert.ok(names.length >= 15 && names.includes('CompanyGmaoSettings.vue') && names.includes('CompanyGmao.vue'), 'the maintenance views are found');
  const sheet = (path) => readFileSync(new URL(path, dir), 'utf8');
  assert.deepEqual(names.flatMap((name) => untyped(readFileSync(new URL(name, dir), 'utf8'), name, sheet)), []);
});

test('the check sees a bare button, and accepts one its view gives a typeface', () => {
  const view = (template, style) => `<template>${template}</template>\n<style scoped>${style}</style>`;
  const row = '<div class="list"><button class="row"><strong>Site</strong></button></div>';
  assert.deepEqual(untyped(view(row, '.row { color: red; }')), ['view.vue:1 <button class="row">']);
  assert.deepEqual(untyped(view(row, '.row:hover { font-family: var(--bz-font-ui); }')).length, 1, 'a state is not the button at rest');
  assert.deepEqual(untyped(view(row, '.row { font-family: system-ui; }')).length, 1, 'the system typeface is the fault itself');
  assert.deepEqual(untyped(view(row, '.other button { font-family: var(--bz-font-ui); }')).length, 1, 'a rule for another place does not reach it');
  for (const style of ['.row { font-family: var(--bz-font-ui); }', '.list button { font: inherit; }', '.list > .row { font-family: var(--bz-font-ui); }', 'button { font-family: var(--bz-font-ui); }'])
    assert.deepEqual(untyped(view(row, style)), [], style);
  assert.deepEqual(untyped(view('<button class="bz-btn bz-btn--primary">Save</button>', '')), []);
  assert.deepEqual(untyped(view('<nav><button>Tab</button></nav>', 'nav a { font-family: var(--bz-font-ui); }')), ['view.vue:1 <button>']);
  // A rule that needs a place outside the view, or that the check cannot read, does not excuse the view.
  for (const style of ['.screen .list button { font: inherit; }', '.list :is(a, h2) { font: inherit; }', '.list [type] { font: inherit; }', '.list * { font: inherit; }'])
    assert.deepEqual(untyped(view(row, style)).length, 1, style);
  assert.deepEqual(untyped(view(row, '.list :is(button, a) { font: inherit; }\n.a, .list .row { font: inherit; }')), []);
  const brought = `<script setup>\nimport "./rows.css";\n</script>\n<template>${row}</template>`;
  assert.deepEqual([untyped(brought).length, untyped(brought, 'view.vue', (path) => (path === './rows.css' ? '.row { font: inherit; }' : ''))], [1, []], 'a sheet the view brings in counts as its own');
});
