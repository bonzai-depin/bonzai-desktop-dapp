import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;
async function mount(page) {
  const errors = []; page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(15000);
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>html,body,#app{height:100%;overflow:hidden}.bz-tab-shell{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden}.company-tab{height:calc(100vh - 32px);min-height:calc(100vh - 32px);overflow:auto}body{margin:0;background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}*{box-sizing:border-box}</style><div id="app"></div>');
  await page.evaluate(async () => {
    // The retired license API is still exposed for compatibility; opening a workspace must never ask it anything.
    window.licenseCalls = []; window.selectedTemplate = null;
    window.electronAPI = { store: { get: async () => [] }, workspace: new Proxy({}, { get: (_target, method) => async () => { window.licenseCalls.push(method); return { unlocked: true }; } }) };
    const { skillService } = await import('/src/services/skill.service.js');
    skillService.initializeSkills = async () => {}; skillService.getAllSkills = () => [
      { id: 'meditation-forge-v1.0.0', name: 'Meditation Forge', inputs: { intention: { label: 'Intention' }, duration: { label: 'Minutes' } }, requirements: { requiredApis: ['llm', 'audio', 'image'] } },
      { id: 'mass-chat-v1.0.0', name: 'Model comparison', description: 'Compare responses from local models.' },
      { id: 'roleplay-companion-v1.0.0', name: 'Roleplay' },
      { id: 'disabled-test', name: 'Not installed', disabled: true },
    ];
    const source = await (await fetch('/src/components/company/CompanyWorkspaceAccess.vue')).text();
    const runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const localeUrl = source.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)?.[1] || '/src/i18n/index.js';
    const { createApp, h } = await import(runtime);
    const { i18n, createI18nPlugin } = await import(localeUrl); i18n.setLocale('en'); window.testLocale = i18n;
    const { default: Access } = await import('/src/components/company/CompanyWorkspaceAccess.vue');
    createApp({ render: () => h(Access, { onChooseTemplate: id => { window.selectedTemplate = id; } }, { default: () => h('div', { class: 'bz-tab-shell company-tab' }, [h('div', { style: 'min-height:2000px' }, 'Workspace records'), h('button', 'Bottom action')]) }) }).use(createI18nPlugin()).mount('#app');
  });
  await page.locator('.catalog-notice').waitFor({ state: 'hidden' });
  await page.locator('.workflow-preview').waitFor();
  return errors;
}

// AGENTS.md: no workspace license is required. The paid checkout was retired, so Smart Workflows opens on its
// discovery screen with no price or payment control, and My workflows opens the records at once.
test('a workspace opens without payment: discovery first, then the records, with nothing asking to pay', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); const errors = await mount(page);
    assert.equal(await page.getByText('Workspace records').count(), 0);
    assert.ok(await page.locator('.discovery-item').count() > 4);
    assert.match(await page.locator('.workflow-preview').innerText(), /You provide[\s\S]*You get/);
    await page.locator('.discovery-item').filter({ hasText: 'Meditation Forge' }).click();
    assert.match(await page.locator('.workflow-preview').innerText(), /Guided narration/);
    assert.match(await page.locator('.workflow-preview').innerText(), /Minutes/);
    // The controls, not the workflows listed: a template that tracks payments is no control asking to pay.
    const asks = await page.locator('button, a[href], [role="button"]').evaluateAll(controls => controls
      .filter(control => !control.closest('.discovery-item'))
      .map(control => `${control.getAttribute('aria-label') || ''} ${control.getAttribute('title') || ''} ${control.innerText}`)
      .filter(name => /\b(pay|unlock|buy|checkout|purchase)\b|\blicen[cs]e\b/i.test(name)));
    assert.deepEqual(asks, [], 'no control asks to pay');
    assert.doesNotMatch(await page.locator('.workspace-access').innerText(), /\b(USDC|ETH)\b|Pay by card|license/i);
    await page.getByRole('searchbox').fill('invoice');
    await page.locator('.discovery-item').filter({ hasText: 'Invoicing' }).click();
    for (const [width, theme, language] of [[1440, 'dark', 'en'], [1440, 'light', 'fr'], [390, 'dark', 'fr'], [390, 'light', 'fr']]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(({ theme, language }) => { document.documentElement.dataset.theme = theme; window.testLocale.setLocale(language); document.querySelector('.workspace-access').scrollTo(0, 0); }, { theme, language });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `document fits ${width}`);
      assert.ok(await page.locator('.workspace-access').evaluate(element => element.scrollWidth <= element.clientWidth), `workspace fits ${width}`);
    }
    await page.evaluate(() => window.testLocale.setLocale('en'));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'My workflows', exact: true }).click();
    await page.getByText('Workspace records').waitFor();
    await page.locator('.company-tab').evaluate(element => { element.scrollTop = element.scrollHeight; });
    assert.ok(await page.locator('.company-tab').evaluate(element => element.scrollTop > 0));
    await page.getByRole('button', { name: 'Bottom action', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.licenseCalls), [], 'opening a workspace never asks the license API');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('choosing a template is explicit and opens it without payment', { skip: !url, timeout: 45000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage(); const errors = await mount(page);
    await page.locator('.discovery-item').filter({ hasText: 'Meditation Forge' }).click();
    assert.equal(await page.getByText('Workspace records').count(), 0, 'browsing does not leave the introduction');
    await page.getByRole('button', { name: 'Use this template', exact: true }).click();
    await page.getByText('Workspace records').waitFor();
    assert.equal(await page.evaluate(() => window.selectedTemplate), 'meditation-forge-v1.0.0');
    assert.deepEqual(await page.evaluate(() => window.licenseCalls), []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
