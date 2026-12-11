import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';

// Importing companions in Roleplay says what happened in the catalog's notice, in the owner's language, never in a
// native dialog: how many joined the roster, how many were turned away by the companion rules, the creator's own
// (each one named in the tip with the rule it breaks, in the owner's language), that nothing in the file was new, or
// that the file could not be read (the error in the tip). After an import, focus is on the first companion it
// brought, which is not chosen for the owner.
const url = process.env.BONZAI_UI_URL;
const file = (name, body) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
const adult = (name, age = 30) => ({ name, age, gender: 'female', description: `${name}, a companion from a file.` });
const robot = { name: 'Robo', age: 'old', gender: 'robot' };
const [en, fr, ru] = ['en', 'fr', 'ru'].map((locale) => agentScreenMessages[locale].agentScreen);
const rule = (lines, key) => lines[key].replace('{min}', '21').replace('{max}', '60');

test('a companion import says what it did in the catalog\'s notice, and puts focus on the roster', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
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
