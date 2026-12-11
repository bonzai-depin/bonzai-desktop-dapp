import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { routeModuleStub } from './helpers/module-stub.mjs';

// Review 36, D6: a companion saved before the creator's rules (an adult human aged 21 to 60) that breaks one of them
// now stays in the roster, named with the rule it breaks, with a Fix that opens it in the creator. Its chats so far
// continue; a new chat with it waits until it is fixed, and a fresh start never deletes its chat for one that cannot
// begin. What the creator makes next takes its place, under its id, so its chats stay with it.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/image/quality', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;
// Juno's gender is "robot": the load's safety net (validateCompanionAge) turns away only "android", and the creator's
// rules turn away any non-human. Odile is 70: the safety net turns away only a minor. Both are kept, and both owe a fix.
const juno = { id: 'juno', name: 'Juno Vale', firstName: 'Juno', age: 30, gender: 'robot', description: 'Juno, a guide who knows every trail.', isCustom: true };
const odile = { id: 'odile', name: 'Odile Marchand', firstName: 'Odile', age: 70, gender: 'female', description: 'Odile, a retired cartographer who tells stories of the coast.', isCustom: true };

test('a saved companion that breaks a rule says which, keeps its chats, starts no new one, and is fixed in its place', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
    page.setDefaultTimeout(10000);
    const errors = [], dialogs = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); dialog.dismiss(); });
    const deps = await servedDepsVersion(url);
    // Level-4 access, stood in for: the start panel shows only with it. No wallet is read.
    await routeModuleStub(page, 'src/composables/useBonzaiWeb3.js', `import { ref } from '/node_modules/.vite/deps/vue.js?v=${deps}';
export const useBonzaiWeb3 = () => ({ hasAccess: ref(true), isConnected: ref(false), walletAddress: ref(null), connect: async () => {}, highestLevel: ref(4) });
export default useBonzaiWeb3;`);
    // Every model is ready, so what holds a new chat back is the companion alone.
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: true } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><div id="test"></div>');
    await page.evaluate(async ({ servedDeps, juno, odile }) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const { roleplayCompanion, DEFAULT_SCENARIOS } = await import(compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1]);
      const { createI18nPlugin, i18n } = await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      // Odile's chats, saved before the rules on her story's track, one on each stage under the key the default settings
      // make: whichever stage the view opens on has one.
      const track = { id: 'odile-story', companionId: 'odile', name: 'Our story', points: 0, scenes: {}, journal: [], events: [], createdAt: 1 };
      const chat = (scenario) => ({ companion: odile, scenario, history: [{ role: 'user', content: 'Tell me about the lighthouse.' }], settings: { journeyTrackId: track.id }, updatedAt: Date.now() });
      window.saved = {
        roleplayCompanions: [juno, odile],
        roleplayJourneysV1: { version: 1, tracks: [track] },
        roleplaySessions: Object.fromEntries(DEFAULT_SCENARIOS.map((scenario) => [`odile__${scenario.id}__pg13__text+image__${track.id}`, chat(scenario)])),
      };
      window.chats = Object.keys(window.saved.roleplaySessions);
      window.electronAPI = {
        checkModel: async () => true,
        store: {
          get: async (key, fallback) => key in window.saved ? structuredClone(window.saved[key]) : fallback,
          set: async (key, value) => { window.saved[key] = structuredClone(value); },
        },
      };
      // No model runs here: the creator's next companion is the one the test gives.
      roleplayCompanion.execution.generateCompanionProgressive = async () => ({ ...window.next });
      createApp({ render: () => h(Roleplay, { skill: roleplayCompanion }) })
        .use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
    }, { servedDeps: deps, juno, odile });
    const selector = page.getByRole('region', { name: 'Companion selector' });
    const portrait = (name) => selector.getByRole('button', { name, exact: true }).first();
    const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
    await portrait(juno.name).waitFor();

    // Juno is not human. Chosen, the stage says so with the rule, and offers Fix.
    await portrait(juno.name).click();
    const stageNotice = selector.locator('.roleplay-rule-notice');
    await stageNotice.filter({ hasText: 'Juno Vale breaks a companion rule. Companions must be human. Its chats so far continue; a new chat waits until it is fixed.' }).waitFor();
    assert.match(await described(stageNotice.getByRole('button', { name: 'Fix' })), /new version of Juno Vale that follows the rules/);
    // The first stage is chosen as the view opens.
    await page.locator('.stage-selector__choose', { hasText: 'Selected' }).first().waitFor({ state: 'attached' });
    const start = page.locator('.roleplay-primary-start');
    await start.waitFor();
    assert.ok(await start.isDisabled(), 'a new chat with Juno waits until Juno is fixed');
    assert.equal(await described(start), 'Fix Juno Vale before starting a new chat. Its chats so far can be resumed.');

    // Odile is 70: her chat so far is found, and resumes; a fresh start, which would delete it, waits for the fix.
    await portrait(odile.name).click();
    await stageNotice.filter({ hasText: 'Odile Marchand breaks a companion rule. Its age must be a number from 21 to 60.' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.roleplay-primary-start')?.textContent.includes('Resume or start over'));
    assert.ok(!(await start.isDisabled()), 'her chat can be resumed');
    await start.click();
    const manager = page.locator('.session-manager-overlay');
    const fresh = manager.getByRole('button', { name: 'Delete and start over' });
    await fresh.waitFor();
    assert.ok(await fresh.isDisabled());
    assert.equal(await described(fresh), 'Fix Odile Marchand before starting a new chat. Its chats so far can be resumed.');
    assert.ok(!(await manager.getByRole('button', { name: 'Resume session' }).isDisabled()));
    assert.ok(await page.evaluate(() => window.chats.every((key) => !!window.saved.roleplaySessions[key])), 'her chats are kept');
    await manager.locator('button').first().click();
    await manager.waitFor({ state: 'detached' });

    // Fix opens the creator on Odile; what it makes next takes her place, under her id, and her chat stays hers.
    await stageNotice.getByRole('button', { name: 'Fix' }).click();
    const creatorNotice = page.locator('.agent-fix-notice');
    await creatorNotice.filter({ hasText: 'What you make next takes the place of Odile Marchand, and its chats are kept. Its age must be a number from 21 to 60.' }).waitFor();
    assert.equal(await page.locator('.agent-creation-textarea').inputValue(), odile.description, 'her description, kept to start from');
    await page.evaluate(() => { window.next = { name: 'Odile Marchand', firstName: 'Odile', age: 58, gender: 'female', description: 'Odile, a cartographer who tells stories of the coast.' }; });
    await page.locator('.agent-generate').click();
    await page.waitForFunction(() => (window.saved.roleplayCompanions || []).some((c) => c.id === 'odile' && c.age === 58));
    const roster = await page.evaluate(() => window.saved.roleplayCompanions.filter((c) => /Odile/.test(c.name)).map((c) => [c.id, c.age]));
    assert.deepEqual(roster, [['odile', 58]], 'one Odile, in her place, now 58');
    await creatorNotice.waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => window.chats.every((key) => !!window.saved.roleplaySessions[key])), 'her chats are still hers');
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
