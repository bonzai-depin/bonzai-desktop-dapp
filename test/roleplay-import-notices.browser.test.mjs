import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';
import { routeModuleStub } from './helpers/module-stub.mjs';

// Importing companions in Roleplay says what happened in the catalog's notice, in the owner's language, never in a
// native dialog: how many joined the roster, how many were turned away by the companion rules, the creator's own
// (each one named in the tip with the rule it breaks, in the owner's language), that nothing in the file was new, or
// that the file could not be read (the error in the tip). After an import, focus is on the first companion it
// brought, which is not chosen for the owner.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url = process.env.BONZAI_UI_URL;
const file = (name, body) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
const adult = (name, age = 30) => ({ name, age, gender: 'female', description: `${name}, a companion from a file.` });
const robot = { name: 'Robo', age: 'old', gender: 'robot' };
const [en, fr, ru] = ['en', 'fr', 'ru'].map((locale) => agentScreenMessages[locale].agentScreen);
const rule = (lines, key) => lines[key].replace('{min}', '21').replace('{max}', '60');

test('a companion import says what it did in the catalog\'s notice, and puts focus on the roster', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const dialogs = [];
    page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.dismiss(); });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="test"></div>');
    await page.route('**/pipelines/plan', route => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', route => route.fulfill({ json: { ok: true } }));
    await page.evaluate(async servedDeps => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
      const { roleplayCompanion } = await import('/src/skills/flagship.js');
      // The catalog the view imports, at its exact URL, so a hot update cannot split the view's catalog from this one.
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const { createI18nPlugin, i18n } = await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.setLocale = locale => i18n.setLocale(locale);
      window.chosen = [];
      createApp({ render: () => h(Roleplay, { skill: roleplayCompanion, onCompanionSelected: companion => window.chosen.push(companion.id) }) })
        .use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
    }, await servedDepsVersion(url));
    const selector = page.getByRole('region', { name: 'Companion selector' });
    await selector.locator('.companion-selector__portrait').first().waitFor();
    const input = page.locator('input[type=file][accept=".json"]').first();
    const notice = page.locator('.roleplay-import-notice');
    const body = () => notice.locator('.bz-notice__body');
    const tip = () => body().evaluate(element => element.__bzTip);
    const importing = async (upload, text) => {
      await input.setInputFiles(upload);
      await notice.filter({ hasText: text }).waitFor();
      return (await body().textContent()).trim();
    };

    // A file that is not a companion export, and one that is not JSON at all: each says so, as an alert.
    assert.equal(await importing(file('notes.json', { type: 'something-else' }), 'not a companion export'), 'This file is not a companion export from BonzAI.');
    assert.equal(await notice.getAttribute('role'), 'alert');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--danger')));
    assert.equal(await importing(file('broken.json', '{"type": "bonzai-companions", '), 'could not be imported'), 'The companions could not be imported.');
    const parse = await tip();
    assert.equal(parse.name, 'Details');
    assert.match(parse.text, /JSON/, 'what the reader said is in the tip only');
    // JSON, but no export: null, a number, a list. Each is not a companion export, never a script's error.
    for (const [name, body] of [['null.json', 'null'], ['number.json', '42'], ['list.json', '[{"name": "Lena"}]']]) {
      await notice.getByRole('button').click();
      await notice.waitFor({ state: 'detached' });
      assert.equal(await importing(file(name, body), 'not a companion export'), 'This file is not a companion export from BonzAI.', name);
      assert.ok(!(await tip())?.text, `${name}: nothing to explain`);
    }

    // Three the creator would keep (one with no age, which is its 25) and three it would not: a minor, a robot whose age
    // is "old", and a 75-year-old. The notice states the rules; the tip names each one turned away and its rule.
    const before = await page.evaluate(() => window.chosen.length);
    const { age: _, ...ageless } = adult('Mira Sol');
    const mixed = file('cast.json', { type: 'bonzai-companions', companions: [adult('Odile Marchetti'), adult('Ravi Okafor', 44), ageless, adult('Young One', 16), robot, adult('Elder Vance', 75)] });
    assert.equal(await importing(mixed, 'imported'), '3 companions imported. 3 companions were not imported: companions must be adult humans, 21 to 60.');
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--warning')));
    assert.equal((await tip()).text, `Young One: ${rule(en, 'ruleAgeRange')} Robo: ${en.ruleNotHuman} Elder Vance: ${rule(en, 'ruleAgeRange')}`);
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Odile Marchetti');
    assert.equal(await page.evaluate(() => window.chosen.length), before, 'focus shows the new companion; it does not choose it');

    // The two it took, again: nothing new, said in the neutral tone.
    const again = file('again.json', { type: 'bonzai-companions', companions: [adult('Odile Marchetti'), adult('Ravi Okafor', 44)] });
    assert.equal(await importing(again, 'No new companions'), 'No new companions in this file: each one is already in your roster or has no name.');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--info')));
    // Only companions the rules turn away: nothing imported, said as a failure.
    assert.equal(await importing(file('young.json', { type: 'bonzai-companion', companion: adult('Too Young', 12) }), 'was not imported'), '1 companion was not imported: companions must be adult humans, 21 to 60.');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--danger')));

    // In French, and closed by its own button.
    await page.evaluate(() => window.setLocale('fr'));
    assert.equal(await importing(file('fr.json', { type: 'bonzai-companion', companion: adult('Hélène Duval') }), 'importé'), '1 compagnon importé.');
    await notice.getByRole('button').click();
    await notice.waitFor({ state: 'detached' });
    // The rules a companion breaks, in French and in Russian: no English in the tip but the companions' own names.
    assert.equal(await importing(file('robot.json', { type: 'bonzai-companion', companion: robot }), 'pas été importé'), fr.importRejected.split(' | ')[0]);
    assert.equal((await tip()).text, `Robo: ${fr.ruleNotHuman}`);
    await page.evaluate(() => window.setLocale('ru'));
    assert.equal(await importing(file('ru.json', { type: 'bonzai-companions', companions: [robot, adult('Elder Vance', 75)] }), 'Не импортировано'), ru.importRejected.replace('{count}', '2'));
    const russian = (await tip()).text;
    assert.equal(russian, `Robo: ${ru.ruleNotHuman} Elder Vance: ${rule(ru, 'ruleAgeRange')}`);
    assert.doesNotMatch(russian.replace(/Robo|Elder Vance/g, ''), /[A-Za-z]/, 'no English');

    assert.deepEqual(dialogs, [], 'no native dialog');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A scenario import and a session import say what they did in their own section's notice, never in a native dialog.
// A session file's companions follow the creator's rules: a session whose companion breaks them is not imported, nor
// is a companion the file brings, each named in the tip. A session saved before, whose companion fails the age check,
// is neither listed nor resumed.
test('scenario and session imports say what they did in their own section, and follow the companion rules', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const dialogs = [];
    page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.dismiss(); });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const deps = await servedDepsVersion(url);
    // Level-4 access, stood in for: the sessions section shows only with it. No wallet is read.
    await routeModuleStub(page, 'src/composables/useBonzaiWeb3.js', `import { ref } from '/node_modules/.vite/deps/vue.js?v=${deps}';
export const useBonzaiWeb3 = () => ({ hasAccess: ref(true), isConnected: ref(false), walletAddress: ref(null), connect: async () => {}, highestLevel: ref(4) });
export default useBonzaiWeb3;`);
    await page.route('**/pipelines/plan', route => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', route => route.fulfill({ json: { ok: true } }));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><div id="test"></div>');
    const featured = await page.evaluate(async servedDeps => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
      const { roleplayCompanion, DEFAULT_COMPANIONS } = await import('/src/skills/flagship.js');
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const { createI18nPlugin, i18n } = await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.setLocale = locale => i18n.setLocale(locale);
      const first = (Array.isArray(DEFAULT_COMPANIONS) ? DEFAULT_COMPANIONS : Object.values(DEFAULT_COMPANIONS))[0];
      // A session saved before the rules, under the first companion's id, whose companion is 16: never listed.
      const old = { companion: { ...first, age: 16 }, scenario: { id: 'old_scene', name: 'Old scene' }, history: [{ role: 'user', content: 'Hello' }], settings: {} };
      // The device's store: what was saved is read back.
      window.saved = { roleplaySessions: { [`${first.id}__old_scene__pg13__text+image`]: old } };
      window.electronAPI = { store: {
        get: async (key, fallback) => key in window.saved ? structuredClone(window.saved[key]) : fallback,
        set: async (key, value) => { window.saved[key] = structuredClone(value); },
      } };
      createApp({ render: () => h(Roleplay, { skill: roleplayCompanion }) })
        .use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
      return first;
    }, deps);
    // Its portrait chooses it.
    await page.getByRole('region', { name: 'Companion selector' }).getByRole('button', { name: featured.name, exact: true }).first().click();
    await page.getByRole('heading', { name: `Roleplay Sessions with ${featured.name}` }).waitFor();
    const sessions = page.locator('.sessions-header').locator('..');
    await sessions.waitFor();
    assert.equal(await sessions.locator('.saved-session-card').count(), 0, 'the session whose companion is 16 is not listed');

    const notice = page.locator('.roleplay-import-notice');
    const body = () => notice.locator('.bz-notice__body');
    const tip = () => body().evaluate(element => element.__bzTip);
    const importing = async (input, upload, text) => {
      await input.setInputFiles(upload);
      await notice.filter({ hasText: text }).waitFor();
      return (await body().textContent()).trim();
    };

    // Scenarios: the notice is in the scenario section, never at the roster's top.
    const scenarioInput = page.locator('input[type=file][accept=".json"]').nth(1);
    const scenarioSection = page.getByRole('button', { name: 'Import scenarios' }).locator('xpath=ancestor::div[contains(@class, "models__activity--payouts")][1]');
    assert.equal(await importing(scenarioInput, file('other.json', { type: 'bonzai-companions', companions: [] }), 'not a scenario export'), 'This file is not a scenario export from BonzAI.');
    assert.equal(await notice.getAttribute('role'), 'alert');
    assert.equal(await scenarioSection.locator('.roleplay-import-notice').count(), 1, 'said in the scenario section');
    for (const [name, text] of [['null.json', 'null'], ['list.json', '[{"name": "Harbor"}]']])
      assert.equal(await importing(scenarioInput, file(name, text), 'not a scenario export'), 'This file is not a scenario export from BonzAI.', name);
    assert.equal(await importing(scenarioInput, file('broken.json', '{"type": "bonzai-scenarios", '), 'could not be imported'), 'The scenarios could not be imported.');
    assert.match((await tip()).text, /JSON/, 'what the reader said is in the tip only');
    const scenes = file('scenes.json', { type: 'bonzai-scenarios', scenarios: [{ name: 'Night Harbor', description: 'A quiet dock.' }, { name: 'Rooftop Garden' }, null, { description: 'no name' }] });
    assert.equal(await importing(scenarioInput, scenes, 'imported'), '2 scenarios imported.');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--success')));
    assert.equal(await importing(scenarioInput, scenes, 'No new scenarios'), 'No new scenarios in this file: each one is already in your list or has no name.');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--info')));

    // Sessions: one with this companion, one whose companion is 16, and the file's own companions, one a robot.
    const sessionInput = page.locator('input[type=file][accept=".json"]').nth(2);
    assert.equal(await importing(sessionInput, file('notes.json', [1, 2]), 'not a session export'), 'This file is not a session export from BonzAI.');
    assert.equal(await sessions.locator('.roleplay-import-notice').count(), 1, 'said in the sessions section');
    const scene = { id: 'night_harbor', name: 'Night Harbor' };
    const backup = file('sessions.json', {
      sessions: {
        [`${featured.id}__night_harbor__pg13__text+image`]: { companion: featured, scenario: scene, history: [{ role: 'user', content: 'Good evening' }], settings: {} },
        young__night_harbor__pg13__text: { companion: adult('Young One', 16), scenario: scene, history: [], settings: {} },
        incomplete: { companion: featured, scenario: scene },
      },
      customCompanions: [adult('Nadia Brook', 33), robot],
    });
    assert.equal(await importing(sessionInput, backup, 'imported'),
      '1 session imported. 1 companion imported. 1 session was not imported: companions must be adult humans, 21 to 60. 1 companion was not imported: companions must be adult humans, 21 to 60.');
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--warning')));
    assert.equal((await tip()).text, `Young One: ${rule(en, 'ruleAgeRange')} Robo: ${en.ruleNotHuman}`);
    assert.equal(await sessions.locator('.saved-session-card').count(), 1, 'the session with this companion is listed; the one saved before is not');
    assert.deepEqual(Object.keys(await page.evaluate(() => window.saved.roleplaySessions || {})).sort(),
      [`${featured.id}__night_harbor__pg13__text+image`, `${featured.id}__old_scene__pg13__text+image`].sort(), 'the turned-away session is not saved');
    // Only a session whose companion breaks the rules: nothing imported, said as a failure, in French.
    await page.evaluate(() => window.setLocale('fr'));
    const onlyYoung = file('young.json', { companion: adult('Petite', 12), scenario: scene, settings: {} });
    assert.equal(await importing(sessionInput, onlyYoung, 'pas été importée'), fr.sessionRejected.split(' | ')[0]);
    assert.ok(await notice.evaluate(element => element.classList.contains('bz-notice--danger')));
    assert.equal((await tip()).text, `Petite: ${rule(fr, 'ruleAgeRange')}`);
    await notice.getByRole('button').click();
    await notice.waitFor({ state: 'detached' });

    assert.deepEqual(dialogs, [], 'no native dialog');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
