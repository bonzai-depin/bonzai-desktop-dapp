import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// Smart Agents creates and keeps agents; workflows run in a team's studio. Each screen it shows the guide has a tour
// of its own, so the guided tour never falls back to another screen's; the runner a team's studio embeds is not one
// of its screens. Creating an agent asks for a language model and the portrait pipeline only, and a hire that fails
// stays put and says so in words.
test('each Smart Agents screen has its own tour and an embedded runner shows the guide none; Create Agent needs only a language model and the portrait; a failed hire stays put', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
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
      // The guide's modules at the URLs the view imports, so the screen it reports is the one read here.
      const guideUrl = (name) => componentSource.match(new RegExp(`from ["']([^"']*/services/guide/${name}\\.js[^"']*)["']`))[1];
      window.guide = { ...(await import(guideUrl('viewScreens'))), ...(await import('/src/services/guide/tours.js')) };
      window.mountEmbedded = () => {
        const host = document.body.appendChild(document.createElement('div'));
        window.embedded = createApp({ render: () => h(SmartAgent, { companyWorkflowId: 'video-captioning-v1.0.0', ref: instance => { window.embeddedView = instance; } }) }).use(pinia).use(createI18nPlugin());
        window.embedded.mount(host);
      };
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
    await page.evaluate(() => window.completeAgentRefresh());
    assert.equal(await page.evaluate(() => window.agentView.activeTab), 'browseAgents', 'Smart Agents opens on Create Agent');
    // Every screen the rail offers, as the guide sees it: each names a tour of its own in VIEW_TOURS.
    const screens = [];
    for (const item of await page.locator('.agent-mode-tabs .bz-mode-chip, .agent-command-rail .agent-rail-item').all()) {
      await item.click();
      screens.push(await page.evaluate(() => {
        const screen = window.guide.viewScreens.agent;
        return { screen, own: Object.hasOwn(window.guide.VIEW_TOURS.agent, screen), tour: window.guide.tourForView('agent', screen) };
      }));
    }
    assert.deepEqual(screens, [{ screen: 'create', own: true, tour: 'agent' }, { screen: 'mine', own: true, tour: 'agent-mine' }]);
    await page.locator('.agent-mode-tabs .bz-mode-chip, .agent-command-rail .agent-rail-item').first().click();
    // The runner a team's studio embeds tells the guide nothing: the Agents view keeps the screen it showed.
    await page.evaluate(() => { window.completeAgentRefresh = null; window.mountEmbedded(); });
    await page.waitForFunction(() => window.completeAgentRefresh);
    await page.evaluate(() => window.completeAgentRefresh());
    await page.waitForFunction(() => window.embeddedView?.activeTab === 'my-skills' && window.embeddedView.selectedSkillId === 'video-captioning-v1.0.0');
    assert.equal(await page.evaluate(() => window.guide.viewScreens.agent), 'create');
    await page.evaluate(() => window.embedded.unmount());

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
