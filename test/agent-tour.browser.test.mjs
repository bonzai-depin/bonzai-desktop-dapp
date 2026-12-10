import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';

// A tour has three to six steps on each screen it explains. Smart Agents' My Agents showed two (the modes and
// the whole list), because the create step and the mine step exclude each other. My Agents shows its modes, the
// wallet's refresh and its agents.
const url = process.env.BONZAI_UI_URL;

test('the Smart Agents tour walks My Agents in three steps', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/pipelines/plan', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="agent-test"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      window.electronAPI = { checkModel: async () => false, store: { get: async (_key, fallback) => fallback, set: async () => true } };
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
    }, await servedDepsVersion(url));
    await page.waitForFunction(() => window.agentView);
    await page.evaluate(() => { window.agentView.activeTab = 'my-agents'; });
    await page.locator('.owned-agents').waitFor();
    const steps = await page.evaluate(async () => {
      const { presentSteps } = await import('/src/services/guide/tour.js');
      const { appTour } = await import('/src/services/guide/tours.js');
      const { i18n } = await import('/src/i18n/index.js');
      return presentSteps(appTour('agent', i18n.t)).map(step => step.target);
    });
    assert.deepEqual(steps, ['agent-modes', 'agent-mine-refresh', 'agent-mine']);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
