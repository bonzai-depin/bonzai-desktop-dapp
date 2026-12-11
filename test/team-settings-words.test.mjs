// The team settings are read by an owner in one of seven languages. A label, an option or a tip written in the
// template stays in English for six of them (review 34: "Timezone", "Currency", "Autonomy" on a French screen).
// So every word of the settings is a key of the company catalog, every control says what it changes, and every
// control is read by the code that runs a team: one that is saved and read nowhere promises what nothing keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { companyScreenRows } from '../src/i18n/screen-company.js';
import { textModeChoice, textModeSaved } from '../src/services/company/charter.js';

const root = new URL('..', import.meta.url).pathname;
const dashboard = readFileSync(join(root, 'src/components/company/CompanyDashboard.vue'), 'utf8');
const from = dashboard.indexOf('<!-- ─── Settings ─── -->'), to = dashboard.indexOf('<Transition name="bz-image-toast">');
assert.ok(from > 0 && to > from, 'the settings block is found in the dashboard');
const block = dashboard.slice(from, to);
const operations = JSON.parse(readFileSync(join(root, 'src/i18n/operations-copy.json'), 'utf8'));
const others = JSON.parse(readFileSync(join(root, 'src/i18n/operations-locales.json'), 'utf8'));

// What each control of the form saves, and how the code that runs a team reads it. Autonomy, conversation memory and
// the daily brief switch were saved and read by nothing (review 34): they left the form, and a control that comes
// to it without a reader named here fails.
const READ = {
  name: /charter\??\.name\b/,
  tone: /experience\??\.tone\b/,
  language: /experience\??\.language\b/,
  responseDetail: /experience\??\.responseDetail\b/,
  timezone: /experience\??\.timezone\b/,
  currency: /rules\??\.currency\b/,
  reserveFloor: /rules\??\.reserveFloor\b/,
  perHeartbeatSpendCap: /rules\??\.perHeartbeatSpendCap\b/,
  ceoMin: /heartbeat\??\.ceoMin\b/,
  roleMin: /heartbeat\??\.roleMin\b/,
  llmMode: /(?:execution|executionMode)\??\.llm\??\.mode\b/,
  llmMaxConcurrent: /execution\??\.llm\??\.maxConcurrent\b/,
  diffusionMode: /execution\??\.diffusion\??\.mode\b/,
  diffusionMaxConcurrent: /execution\??\.diffusion\??\.maxConcurrent\b/,
  providers: /privacy\??\.providers\b/,
};
// The code that runs a team: a view that shows a setting again does not make it do anything.
const running = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|ts)$/.test(name)) running.push(path);
  }
})(join(root, 'src/services'));
for (const dir of ['src/main', 'src/shared', 'src/stores']) (function walk(at) {
  for (const name of readdirSync(at)) {
    const path = join(at, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|ts)$/.test(name)) running.push(path);
  }
})(join(root, dir));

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
  assert.equal(named.length, 7, 'the seven sections are named by key');
  for (const key of named) keys.add(key);
  assert.ok(keys.size >= 50, `the settings name their words by key (${keys.size} found)`);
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

test('every control of the team settings says what it changes', () => {
  const fields = [...block.matchAll(/<label([^>]*)class="charter-field[^"]*"[^>]*>\s*<span>\{\{ \$t\('companyScreen\.([A-Za-z]+)'\) \}\}<\/span>/g)]
    .map((m) => ({ key: m[2], tip: /v-tip="\$t\('companyScreen\.([A-Za-z]+)'\)"/.exec(m[1])?.[1] || null }));
  assert.equal(fields.length, 14, 'the fourteen fields of the settings are read');
  for (const field of fields) {
    assert.equal(field.tip, `${field.key}Tip`, `${field.key} says what it changes`);
    assert.ok(companyScreenRows[`${field.key}Tip`], `${field.key}Tip is in the catalog`);
  }
  for (const action of ['setSaveTip', 'setResetTip', 'setEditMissionTip']) assert.ok(block.includes(`v-tip="$t('companyScreen.${action}')"`), `${action} is on its button`);
});

test('every control the team settings show is saved, and read by the code that runs a team', () => {
  const shown = [...new Set([...block.matchAll(/v-model(?:\.[a-z]+)*="charterDraft\.([A-Za-z]+)"/g)].map((m) => m[1]))].sort();
  assert.deepEqual(shown, Object.keys(READ).sort(), 'a control that joins the form names what reads it; one that leaves is taken off the list');
  assert.equal([...block.matchAll(/v-model(?:\.[a-z]+)*="(?!charterDraft\.)/g)].length, 0, 'the form binds nothing but its draft');
  const from = dashboard.indexOf('async function saveCharter()'), to = dashboard.indexOf('// ─── Role-edit modal', from);
  assert.ok(from > 0 && to > from, 'the save of the settings is found');
  const save = dashboard.slice(from, to), sources = running.map((path) => [path.slice(root.length), readFileSync(path, 'utf8')]);
  for (const [setting, reader] of Object.entries(READ)) {
    assert.ok(new RegExp(`charterDraft\\.${setting}\\b`).test(save), `${setting} is saved with the settings`);
    assert.ok(sources.some(([, text]) => reader.test(text)), `${setting} is read by the code that runs a team`);
  }
  // What left the form because nothing read it. A team that had chosen one keeps it in its record: the save spreads
  // what is stored and writes none of the three, so nothing is lost the day one of them is given a reader.
  for (const gone of ['autonomy', 'memory', 'dailyBrief']) {
    assert.ok(!new RegExp(`\\b${gone}\\b`).test(save), `the save no longer writes ${gone}`);
    assert.ok(!sources.some(([, text]) => new RegExp(`experience\\??\\.${gone}\\b`).test(text)), `experience.${gone} is still read nowhere: give it a reader before it comes back`);
  }
  assert.match(save, /next\.experience = \{\s*\.\.\.\(next\.experience \|\| \{\}\),/, 'the save keeps what the team’s record already holds');
});

test('one text model at a time is one choice, whichever of its two names a team has stored', () => {
  // Nothing that runs a team tells "swap" from "sequential": only "parallel" is ever tested. So the owner is shown
  // one choice for both, and a team that stored either reads as one at a time.
  const compared = running.map((path) => [path.slice(root.length), readFileSync(path, 'utf8')])
    .filter(([, text]) => /mode\s*[!=]==\s*["'](?:swap|sequential)["']|["'](?:swap|sequential)["']\s*[!=]==/.test(text)).map(([path]) => path);
  assert.deepEqual(compared, [], 'a file that tells the two apart makes them two choices again');
  assert.equal(textModeChoice('swap'), 'sequential');
  assert.equal(textModeChoice('sequential'), 'sequential');
  assert.equal(textModeChoice(undefined), 'sequential', 'a team with no mode stored runs one at a time');
  assert.equal(textModeChoice('parallel'), 'parallel');
  // Saving another setting rewrites nothing: the team keeps the name it had.
  assert.equal(textModeSaved('sequential', 'swap'), 'swap');
  assert.equal(textModeSaved('sequential', 'sequential'), 'sequential');
  assert.equal(textModeSaved('parallel', 'swap'), 'parallel');
  assert.equal(textModeSaved('parallel', 'sequential'), 'parallel');
  // Leaving several at once, or a team with nothing stored, takes the name new teams start with.
  assert.equal(textModeSaved('sequential', 'parallel'), 'swap');
  assert.equal(textModeSaved('sequential', undefined), 'swap');
  assert.deepEqual([...block.matchAll(/v-model="charterDraft\.llmMode"[^>]*>\s*((?:<option value="[a-z]+">[^<]*<\/option>\s*)+)/g)].flatMap((m) => [...m[1].matchAll(/value="([a-z]+)"/g)].map((o) => o[1])), ['sequential', 'parallel'], 'the form offers the two choices');
});
