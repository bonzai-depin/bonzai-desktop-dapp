import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// A tour has three to six steps on each screen it explains. Smart Agents' Create Agent and My Agents exclude each
// other, so one tour across both lit a step or two of each, and the creator was one step lighting the whole view,
// over the steps before and after it. Each sub-screen now starts its own tour from the same Guided tour control:
// Create Agent shows the models it still needs, the description, the preview and the step that puts the agent to
// use (which, before there is an agent, says what it will offer); My Agents shows the wallet's refresh and its
// agents. No step lights what another step lights.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// Smart Agents on its own, with the Guided tour control beside it, every pipeline planned as ready and the
// language models present or not.
const mount = async (browser, { modelsPresent }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/pipelines/plan', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/guide.css"></head><body><div id="agent-test"></div></body></html>');
  await page.evaluate(async ({ servedDeps, modelsPresent }) => {
    window.electronAPI = { checkModel: async () => modelsPresent, store: { get: async (_key, fallback) => fallback, set: async () => true } };
    const componentSource = await (await fetch('/src/components/SmartAgent.vue')).text();
    const { useSkillStore } = await import(componentSource.match(/import \{ useSkillStore \} from ["']([^"']+)/)[1]);
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { createPinia } = await import(`/node_modules/.vite/deps/pinia.js?v=${servedDeps}`);
    const { default: SmartAgent } = await import('/src/components/SmartAgent.vue');
    const { default: GuideControl } = await import('/src/components/GuideControl.vue');
    const { createI18nPlugin } = await import('/src/i18n/index.js');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    const pinia = createPinia();
    await useSkillStore(pinia).initialize();
    createApp({ render: () => [h(GuideControl, { view: 'agent' }), h(SmartAgent, { ref: instance => { window.agentView = instance; } })] })
      .use(pinia).use(createI18nPlugin()).directive('tip', vTip).mount('#agent-test');
  }, { servedDeps: await servedDepsVersion(url), modelsPresent });
  await page.waitForFunction(() => window.agentView);
  return { page, errors };
};

// The steps of a tour that are on the page, with their titles in English.
const present = (page, id) => page.evaluate(async id => {
  const { presentSteps } = await import('/src/services/guide/tour.js');
  const { appTour } = await import('/src/services/guide/tours.js');
  const { i18n } = await import('/src/i18n/index.js');
  return presentSteps(appTour(id, i18n.t)).map(step => [step.target, step.title]);
}, id);

// Pairs of present steps whose lit windows (the engine's spotlight, for a card that takes no room) overlap.
const overlapping = (page, id) => page.evaluate(async id => {
  const { presentSteps, spotlight } = await import('/src/services/guide/tour.js');
  const { appTour } = await import('/src/services/guide/tours.js');
  const { i18n } = await import('/src/i18n/index.js');
  const lit = target => {
    const element = [...document.querySelectorAll(`[data-tour="${target}"]`)].find(el => el.getBoundingClientRect().width && el.getBoundingClientRect().height);
    return { target, ...spotlight(element.getBoundingClientRect(), { width: 0, height: 0 }, { width: 1e6, height: 1e6 }) };
  };
  const windows = presentSteps(appTour(id, i18n.t)).map(step => lit(step.target));
  return windows.flatMap((a, i) => windows.slice(i + 1).filter(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
    .map(b => `${a.target} × ${b.target}`));
}, id);

// What the Guided tour control starts: the step count on its first card, and the second step's title.
const started = async page => {
  await page.locator('.bz-guide__control').click();
  const card = page.locator('.bz-tour__card');
  await card.waitFor();
  const count = (await card.locator('[data-part="count"]').textContent()).trim();
  await card.locator('[data-part="next"]').click();
  await page.waitForFunction(() => /^Step 2 /.test(document.querySelector('.bz-tour__count')?.textContent.trim() || ''));
  const second = (await card.locator('[data-part="title"]').textContent()).trim();
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  return { count, second };
};

test('My Agents starts its own tour: the modes, the wallet\'s refresh and its agents, none lit twice', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const { page, errors } = await mount(browser, { modelsPresent: false });
    await page.evaluate(() => { window.agentView.activeTab = 'my-agents'; });
    await page.locator('.owned-agents').waitFor();
    assert.deepEqual((await present(page, 'agent-mine')).map(([target]) => target), ['agent-modes', 'agent-mine-refresh', 'agent-mine']);
    assert.deepEqual(await started(page), { count: 'Step 1 of 3', second: 'Agents your wallet owns' });
    assert.deepEqual(await overlapping(page, 'agent-mine'), []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('Create Agent starts its own tour: models while one is missing, the description, the preview, then what the launch step will offer', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const missing = await mount(browser, { modelsPresent: false });
    await missing.page.locator('[data-tour="agent-create-launch"]').waitFor();
    await missing.page.locator('[data-tour="agent-create-models"]').waitFor();
    // No agent yet: the launch step says what it will offer, not a roleplay it cannot start.
    assert.equal(await missing.page.locator('[data-tour="agent-create-launch"]').getAttribute('data-tour-variant'), 'pending');
    assert.deepEqual(await present(missing.page, 'agent'), [
      ['agent-modes', 'Agents of your own'],
      ['agent-create-models', 'Download what it runs on'],
      ['agent-create-describe', 'Describe it, then generate it'],
      ['agent-create-preview', 'Watch it take shape'],
      ['agent-create-launch', 'Then put it to use'],
    ]);
    assert.deepEqual(await started(missing.page), { count: 'Step 1 of 5', second: 'Download what it runs on' });
    assert.deepEqual(await overlapping(missing.page, 'agent'), []);
    assert.deepEqual(missing.errors, []);

    const ready = await mount(browser, { modelsPresent: true });
    await ready.page.locator('[data-tour="agent-create-launch"]').waitFor();
    await ready.page.waitForFunction(() => window.agentView.modelAvailabilityChecked);
    assert.deepEqual((await present(ready.page, 'agent')).map(([target]) => target), ['agent-modes', 'agent-create-describe', 'agent-create-preview', 'agent-create-launch']);
    assert.deepEqual(await started(ready.page), { count: 'Step 1 of 4', second: 'Describe it, then generate it' });
    assert.deepEqual(await overlapping(ready.page, 'agent'), []);
    assert.deepEqual(ready.errors, []);
  } finally { await browser.close(); }
});
