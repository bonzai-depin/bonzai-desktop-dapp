import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';

const url = process.env.BONZAI_UI_URL;

// Smart Agents creates and keeps agents; workflows run in Smart Workflows. A workflow asked for while Smart Agents
// is still loading is not lost: once its skills are ready it is handed to Smart Workflows, once. Creating an agent
// asks for a language model and the portrait pipeline only, and a hire that fails stays put and says so in words.
test('a workflow asked for during startup goes to Smart Workflows once; Create Agent needs only a language model and the portrait; a failed hire stays put', { skip: !url, timeout: 90000 }, async () => {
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
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      i18n.setLocale('en');
      const pinia = createPinia();
      const skills = useSkillStore(pinia);
      await skills.initialize();
      skills.refresh = () => new Promise(resolve => { window.completeAgentRefresh = resolve; });
      window.agentSkillStore = skills;
      window.handoffs = [];
      window.addEventListener('bonzai:run-agent-workflow', event => window.handoffs.push(event.detail));
      window.hireTransitions = 0;
      window.addEventListener('bonzai:hire-smart-agent', () => window.hireTransitions++);
      window.agentFixture = createApp({ render: () => h(SmartAgent, { ref: instance => { window.agentView = instance; } }) }).use(pinia).use(createI18nPlugin());
      window.agentFixture.mount('#agent-test');
    }, await servedDepsVersion(url));
    await page.waitForFunction(() => window.completeAgentRefresh);
    await page.evaluate(() => window.agentSkillStore.requestSkillNavigation('video-captioning-v1.0.0'));
    assert.deepEqual(await page.evaluate(() => window.handoffs), [], 'nothing is handed over before the skills are ready');
    await page.evaluate(() => window.completeAgentRefresh());
    await page.waitForFunction(() => window.handoffs.length > 0);
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.handoffs), [{ skillId: 'video-captioning-v1.0.0' }], 'handed to Smart Workflows once');
    assert.equal(await page.evaluate(() => window.agentSkillStore.pendingSkillId), null);
    assert.equal(await page.evaluate(() => window.agentView.activeTab), 'browseAgents', 'Smart Agents stays on Create Agent');

    await page.waitForFunction(() => window.agentView.modelAvailabilityChecked);
    assert.equal(await page.evaluate(() => window.agentView.selectedSkillId), 'roleplay-companion-v1.0.0');
    const required = await page.evaluate(() => window.agentView.skillModelRequirements.map(model => ({ key: model.key, type: model.type })));
    assert.ok(required.some(model => model.key === 'image_quality'), 'the portrait pipeline is required');
    assert.deepEqual(required.filter(model => model.key !== 'image_quality' && model.type !== 'llm'), [], 'no scene image or video model is required to create an agent');

    await page.evaluate(async () => {
      window.electronAPI.store.get = async () => { throw new Error('Roster unavailable'); };
      await window.agentView.hireCompanion({ id: 'missing-companion' });
    });
    assert.equal(await page.evaluate(() => window.hireTransitions), 0);
    const toast = await page.locator('.agent-status-toast').innerText();
    assert.doesNotMatch(toast, /Roster unavailable/, 'the raw error stays out of the toast');
    assert.match(toast, /This agent could not be added to a team\. Try again\./);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.agentFixture.unmount());
  } finally { await browser.close(); }
});
