import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

// A music video or anime team's owner sets the rendering limit in the team's Money guardrails: past it, buying the
// rendering of the shots left is proposed. It is the same standing instruction as the sentence, saved with the
// owner's name; a team the market does not weigh shows no such field. Fixture addresses only, no network.
async function mount(page, { template = 'music-video-forge-v1.0.0', configured = true, rules = [], theme = 'dark', locale = 'en', owner = '' } = {}) {
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg)"><div id="app" class="company-screen"></div></body></html>`);
  await page.evaluate(async ([{ template, configured, rules, locale, owner }, servedDeps]) => {
    localStorage.setItem('bz.owner.name', owner);
    window.calls = [];
    window.electronAPI = { db: { team: { onChanged: () => () => {}, brief: async (companyId, method, input) => {
      window.calls.push({ companyId, method, input: input == null ? input : JSON.parse(JSON.stringify(input)) });
      if (method === 'rules') return rules;
      if (method === 'saveRule') return { id: 'rule-1', rule: input.rule, domain: 'market', params: { minutes: input.params.minutes }, approvedBy: input.approvedBy };
      return null;
    } } } };
    const { CONFIG } = await import('/src/config/web3.config.js');
    CONFIG.contributionEconomy.jobEscrowAddress = configured ? `0x${'4'.repeat(40)}` : null;
    CONFIG.companionTokenFactory.contractAddress = configured ? `0x${'5'.repeat(40)}` : null;
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import('/src/components/company/CompanyRenderLimit.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale(locale);
    window.fixture = { i18n };
    const charter = { id: 'forge', name: 'Night Train', template: { id: template }, workspace: { executionWorkflowId: template } };
    createApp({ render: () => h('section', { class: 'charter-card' }, [h(View, { charter })]) }).use(createI18nPlugin()).mount('#app');
  }, [{ template, configured, rules, locale, owner }, await servedDepsVersion(url)]);
}

test('the owner sets the rendering limit in the team settings, with their name, and only where the market weighs the team', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 700 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    await mount(page);
    const field = page.getByLabel('Rendering limit, in minutes');
    await field.waitFor({ timeout: 10000 });
    assert.equal(await field.inputValue(), '60', 'one hour unless the owner says otherwise');
    await page.getByText('Past 60 minutes of rendering left on this device, the team proposes buying it.').waitFor();
    const save = page.getByRole('button', { name: 'Save limit' });
    assert.equal(await save.isDisabled(), true, 'nothing changed yet');
    await field.fill('120');
    assert.equal(await save.isDisabled(), true, 'the owner names themself for the log first');
    await page.getByLabel('Your name, for the log').fill('Camille');
    await field.fill('3');
    assert.equal(await save.isDisabled(), true, 'out of range');
    assert.equal(await page.locator('.render-limit__state').innerText(), 'Give a whole number of minutes between 5 and 1440.');
    await field.fill('120');
    await save.click();
    await page.waitForFunction(() => window.calls.some((c) => c.method === 'saveRule'));
    const saved = await page.evaluate(() => window.calls.find((c) => c.method === 'saveRule'));
    assert.equal(saved.companyId, 'forge');
    assert.deepEqual({ rule: saved.input.rule, params: saved.input.params, confirmed: saved.input.confirmed, approvedBy: saved.input.approvedBy },
      { rule: 'render_limit', params: { minutes: 120 }, confirmed: true, approvedBy: 'Camille' }, 'the same standing instruction as the sentence, with the owner\'s name');
    await page.getByText('Past 120 minutes of rendering left on this device, the team proposes buying it.').waitFor();
    assert.equal(await save.isDisabled(), true, 'saved: nothing left to save');
    assert.equal(await page.getByLabel('Your name, for the log').count(), 0, 'the name is asked once');
    assert.deepEqual(errors, []);
    await page.close();

    // The owner's saved limit is the one shown.
    const again = await browser.newPage({ viewport: { width: 1440, height: 700 } });
    await again.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    await mount(again, { rules: [{ id: 'rule-1', rule: 'render_limit', domain: 'market', params: { minutes: 150 } }], owner: 'Camille' });
    await again.getByText('Past 150 minutes of rendering left on this device, the team proposes buying it.').waitFor({ timeout: 10000 });
    await again.close();

    // No field where the market does not weigh the team: a records team, or no market on the network.
    for (const setup of [{ template: 'maintenance' }, { configured: false }]) {
      const other = await browser.newPage({ viewport: { width: 1440, height: 700 } });
      await other.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
      await mount(other, setup);
      await other.waitForTimeout(400);
      assert.equal(await other.locator('.render-limit').count(), 0, JSON.stringify(setup));
      assert.equal(await other.evaluate(() => window.calls.length), 0, `${JSON.stringify(setup)}: nothing is read`);
      await other.close();
    }
  } finally { await browser.close(); }
});

test('the rendering limit reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 500 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
      await mount(page, { theme });
      const block = page.locator('.render-limit');
      await block.waitFor({ timeout: 10000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/render-limit-${theme}-${width}.png` });
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForTimeout(50);
        assert.doesNotMatch(await block.innerText(), /Rendering limit|Your name|Save limit|Past 60 minutes/, `${locale}: in the owner's language`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
