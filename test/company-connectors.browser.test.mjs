import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// A team's Tools screen reads as sections: the agents on this device, then the catalog of tools to add. The catalog
// starts a section of its own, as far from the agents as the team's other sections are from each other (32 px,
// review 32), not closer than its own heading is to its categories.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

async function mount(page, theme) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div class="company-workspace"><div id="app"></div></div></body></html>`);
  await page.evaluate(async () => {
    const none = () => new Proxy({}, { get: (_, m) => (typeof m === 'string' && m.startsWith('on') ? () => () => {} : async () => []) });
    // The agent connector is off, as it is until the owner switches it on; the team has no tool yet.
    const agentConnector = { status: async () => ({ enabled: false, hasToken: false, listening: false, port: 47731, address: null, error: null }), served: async () => [], onServed: () => () => {} };
    window.electronAPI = new Proxy({ db: new Proxy({ agentConnector }, { get: (t, n) => t[n] ?? none() }) }, { get: (t, n) => t[n] ?? none() });
    const file = '/src/components/company/CompanyConnectors.vue';
    const source = await fetch(file).then((r) => r.text());
    const { createApp, h, reactive } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)?.[1] || '/src/i18n/index.js');
    i18n.setLocale('en');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    const { default: Connectors } = await import(file);
    // As the team screen (CompanyDashboard.vue) does: its workspace sheet comes after the view it holds.
    await import('/src/components/company/company-workspace.css');
    const charter = { id: 'sales', name: 'Ventes', status: 'paused', template: { id: 'sales_team' }, roles: {} };
    const state = reactive({ connectors: [], approvals: [], audit: [], issues: [], goals: [] });
    createApp({ render: () => h(Connectors, { charter, state }) }).directive('tip', vTip).use(createI18nPlugin()).mount('#app');
  });
}

test('the tool catalog starts a section of its own after the agents on this device', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(15000);
      await mount(page, theme);
      await page.locator('.agent-conn').waitFor();
      await page.locator('.conn-catalog-head').waitFor();
      const space = await page.evaluate(() => {
        const at = (selector) => document.querySelector(selector).getBoundingClientRect();
        const section = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bz-space-6')) || 32;
        return { after: Math.round(at('.conn-catalog-head').top - at('.agent-conn').bottom), section };
      });
      assert.equal(space.after, space.section, `${theme} ${width}: the catalog is ${space.after} px after the agents`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/connectors-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
