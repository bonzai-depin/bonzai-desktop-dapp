import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';

// A tour has three to six steps on each screen it explains. Smart Agents' My Agents showed two (the modes and
// the whole list), because the create step and the mine step exclude each other. My Agents shows its modes, the
// wallet's refresh and its agents. Create Agent showed two as well (the modes and the whole view): it shows the
// models it still needs, the creator, and the step that puts the new agent to use.
const url = process.env.BONZAI_UI_URL;

// Smart Agents on its own, with every pipeline planned as ready and the language models present or not.
const mount = async (browser, { modelsPresent }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/pipelines/plan', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="agent-test"></div></body></html>');
  await page.evaluate(async ({ servedDeps, modelsPresent }) => {
    window.electronAPI = { checkModel: async () => modelsPresent, store: { get: async (_key, fallback) => fallback, set: async () => true } };
    const componentSource = await (await fetch('/src/components/SmartAgent.vue')).text();
    const { useSkillStore } = await import(componentSource.match(/import \{ useSkillStore \} from ["']([^"']+)/)[1]);
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { createPinia } = await import(`/node_modules/.vite/deps/pinia.js?v=${servedDeps}`);
    const { default: SmartAgent } = await import('/src/components/SmartAgent.vue');
    const { createI18nPlugin } = await import('/src/i18n/index.js');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    const pinia = createPinia();
    await useSkillStore(pinia).initialize();
    createApp({ render: () => h(SmartAgent, { ref: instance => { window.agentView = instance; } }) }).use(pinia).use(createI18nPlugin()).directive('tip', vTip).mount('#agent-test');
  }, { servedDeps: await servedDepsVersion(url), modelsPresent });
  await page.waitForFunction(() => window.agentView);
  return { page, errors };
};

// The steps of the Smart Agents tour on the page, with their titles in English.
const present = page => page.evaluate(async () => {
  const { presentSteps } = await import('/src/services/guide/tour.js');
  const { appTour } = await import('/src/services/guide/tours.js');
  const { i18n } = await import('/src/i18n/index.js');
  return presentSteps(appTour('agent', i18n.t)).map(step => [step.target, step.title]);
});

test('the Smart Agents tour walks My Agents in three steps', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const { page, errors } = await mount(browser, { modelsPresent: false });
    await page.evaluate(() => { window.agentView.activeTab = 'my-agents'; });
    await page.locator('.owned-agents').waitFor();
    assert.deepEqual((await present(page)).map(([target]) => target), ['agent-modes', 'agent-mine-refresh', 'agent-mine']);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the Smart Agents tour walks Create Agent in three steps, and names the models first while one is missing', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const missing = await mount(browser, { modelsPresent: false });
    await missing.page.locator('[data-tour="agent-create-launch"]').waitFor();
    await missing.page.locator('[data-tour="agent-create-models"]').waitFor();
    assert.deepEqual(await present(missing.page), [
      ['agent-modes', 'Agents of your own'],
      ['agent-create-models', 'Download what it runs on'],
      ['agent-create', 'Describe it, then generate it'],
      ['agent-create-launch', 'Use it now, publish it later'],
    ]);
    assert.deepEqual(missing.errors, []);

    const ready = await mount(browser, { modelsPresent: true });
    await ready.page.locator('[data-tour="agent-create-launch"]').waitFor();
    await ready.page.waitForFunction(() => window.agentView.modelAvailabilityChecked);
    assert.deepEqual((await present(ready.page)).map(([target]) => target), ['agent-modes', 'agent-create', 'agent-create-launch']);
    assert.deepEqual(ready.errors, []);
  } finally { await browser.close(); }
});
