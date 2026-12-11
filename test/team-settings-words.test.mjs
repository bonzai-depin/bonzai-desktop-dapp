// The team settings are read by an owner in one of seven languages. A label, an option or a tip written in the
// template stays in English for six of them (review 34: "Timezone", "Currency", "Autonomy" on a French screen).
// So every word of the settings is a key of the company catalog, every control that changes something says what
// it changes, and a control nothing reads promises nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { companyScreenRows } from '../src/i18n/screen-company.js';

const root = new URL('..', import.meta.url).pathname;
const dashboard = readFileSync(join(root, 'src/components/company/CompanyDashboard.vue'), 'utf8');
const from = dashboard.indexOf('<!-- ─── Settings ─── -->'), to = dashboard.indexOf('<Transition name="bz-image-toast">');
assert.ok(from > 0 && to > from, 'the settings block is found in the dashboard');
const block = dashboard.slice(from, to);
const operations = JSON.parse(readFileSync(join(root, 'src/i18n/operations-copy.json'), 'utf8'));
const others = JSON.parse(readFileSync(join(root, 'src/i18n/operations-locales.json'), 'utf8'));

// What the form saves under `experience`, and the few of them nothing in the product reads yet.
const UNREAD = { autonomy: 'setAutonomy', memory: 'setMemory', dailyBrief: 'setDailyBrief' };

test('no word of the team settings is written in the template', () => {
  const raw = [...block.matchAll(/>([^<>{}]*[A-Za-zÀ-ÿ][^<>{}]*)</g)].map((m) => m[1].trim())
    .filter((text) => text && !/^[a-z_]+$/.test(text)); // an icon's name is not a word the owner reads
  assert.deepEqual(raw, [], 'text written between tags stays in English in six languages');
  const attributes = [...block.matchAll(/\s(?:aria-label|title|placeholder)="([^"]*[A-Za-z][^"]*)"/g)].map((m) => m[1])
    .filter((text) => text !== 'Europe/Paris'); // a zone name is the same in every language
  assert.deepEqual(attributes, [], 'a label written in an attribute is not translated either');
});

test('every word of the team settings has its seven languages', () => {
  const keys = new Set([...block.matchAll(/companyScreen\.([A-Za-z]+)/g)].map((m) => m[1]));
  const named = [...dashboard.matchAll(/\{ id: '[a-z]+', label: i18n\.t\('companyScreen\.([A-Za-z]+)'\), icon:/g)].map((m) => m[1]);
  assert.equal(named.length, 8, 'the eight sections are named by key');
  for (const key of named) keys.add(key);
  assert.ok(keys.size >= 60, `the settings name their words by key (${keys.size} found)`);
  for (const key of keys) {
    const row = companyScreenRows[key];
    assert.ok(Array.isArray(row), `companyScreen.${key} is in the catalog`);
    assert.equal(row.length, 7, `companyScreen.${key} has seven languages`);
    assert.ok(row.every((text) => typeof text === 'string' && text.trim()), `companyScreen.${key} is empty in no language`);
  }
  // The sentences still read through the operations catalog (the privacy switch) are worded in all seven too.
  for (const [, source] of block.matchAll(/\$ui\('((?:[^'\\]|\\.)*)'/g)) {
    const key = operations.keys[source];
    assert.ok(key && operations.fr[key], `“${source.slice(0, 60)}” has a French wording`);
    for (const locale of ['es', 'ja', 'ko', 'ru', 'zh']) assert.ok(others[locale]?.[key], `“${source.slice(0, 60)}” has a ${locale} wording`);
  }
  // A translation that is the English sentence is a missing one. Names that are the same word abroad are listed.
  const same = { setVoiceFormal: ['es'] };
  const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
  for (const key of keys) {
    if (!key.startsWith('set')) continue;
    const row = companyScreenRows[key];
    row.forEach((text, index) => {
      if (index === 0 || text !== row[0]) return;
      assert.ok(same[key]?.includes(locales[index]), `companyScreen.${key} is left in English in ${locales[index]}`);
    });
  }
});

test('a control that changes something says what, and one that nothing reads promises nothing', () => {
  const fields = [...block.matchAll(/<label([^>]*)class="charter-field[^"]*"[^>]*>\s*<span>\{\{ \$t\('companyScreen\.([A-Za-z]+)'\) \}\}<\/span>/g)]
    .map((m) => ({ key: m[2], tip: /v-tip="\$t\('companyScreen\.([A-Za-z]+)'\)"/.exec(m[1])?.[1] || null }));
  assert.equal(fields.length, 17, 'the seventeen fields of the settings are read');
  const silent = new Set(Object.values(UNREAD));
  for (const field of fields) {
    if (silent.has(field.key)) { assert.equal(field.tip, null, `${field.key} changes nothing yet: it has no tip to say otherwise`); continue; }
    assert.equal(field.tip, `${field.key}Tip`, `${field.key} says what it changes`);
    assert.ok(companyScreenRows[`${field.key}Tip`], `${field.key}Tip is in the catalog`);
  }
  for (const action of ['setSaveTip', 'setResetTip', 'setEditMissionTip']) assert.ok(block.includes(`v-tip="$t('companyScreen.${action}')"`), `${action} is on its button`);

  // The day the product reads one of these, it owes the owner a sentence: this fails until it has its tip.
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== 'i18n') walk(path); continue; }
      if (/\.(js|ts|vue)$/.test(name) && !path.endsWith('CompanyDashboard.vue')) files.push(path);
    }
  })(join(root, 'src'));
  const read = (setting) => files.filter((path) => new RegExp(`experience\\??\\.${setting}\\b`).test(readFileSync(path, 'utf8')));
  for (const setting of Object.keys(UNREAD)) assert.deepEqual(read(setting).map((path) => path.slice(root.length)), [], `experience.${setting} is read nowhere: its control says nothing it does not do`);
  for (const setting of ['tone', 'language', 'responseDetail', 'timezone']) assert.ok(read(setting).length, `experience.${setting} is read by the product`);
});
