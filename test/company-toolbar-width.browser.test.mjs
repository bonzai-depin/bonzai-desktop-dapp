// The Smart Workflows toolbar stays on one line at every width the window allows: what gives way is folded to its
// icon or moved into a menu, never cut at the edge. At 720 px an old narrow-screen rule made the team navigation
// zero wide and pushed "New workflow" past the right edge. Fixture teams only.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
// The app's rail beside the view, so the toolbar has the room it has in the window.
const RAIL = 72;

async function mount(page, { teams = 5, theme = 'default' } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/page-layout.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fields.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>html,body,#app{height:100%;min-height:0}body{margin:0;position:relative;background:var(--bz-canvas);color:var(--bz-fg);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}#app{margin-left:${RAIL}px}</style></head><body><main id="app"></main></body></html>`);
  await page.evaluate(async (count) => {
    window.electronAPI = { workspace: { status: async () => ({ unlocked: true, test: true }) }, localExecutionStatus: async () => ({ loaded: 0, loading: 0, activeRequests: 0, activityComplete: true, observedAt: Date.now() }), onModelChanged: () => () => {}, store: { get: async (_k, f) => f ?? [] }, db: { companions: { list: async () => [] }, teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} } } };
    const source = await fetch('/src/components/company/CompanyIntakeWizard.vue').then((r) => r.text());
    const { createApp, h, reactive, computed } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/Company.vue');
    const { default: store } = await import('/src/stores/companyStore.js');
    const { makeCharter } = await import('/src/services/company/charter.js');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale('en');
    const names = ['Maintenance North', 'Atlantic Sales', 'Purchasing and stock', 'Customer billing', 'Music videos'].slice(0, count);
    const companies = names.map((name, i) => ({ ...makeCharter({ name, mission: 'Fixture mission.' }), id: `team-${i}`, status: i ? 'paused' : 'active' }));
    const state = reactive({ ...store.state, ready: true, companies, activeId: companies[0].id, audit: [], approvals: [], issues: [], goals: [], catalog: [], connectors: [] });
    store.state = state;
    store.activeCompany = computed(() => state.companies.find((c) => c.id === state.activeId));
    store.init = async () => {}; store.refreshActive = async () => {}; store.setActive = async (id) => { state.activeId = id; };
    store.loadAllTeamWork = async () => state.companies.map((company) => ({ company, issues: [], approvals: [], goals: [], catalog: [], audit: [] }));
    createApp({ render: () => h(View) }).use(createI18nPlugin()).mount('#app');
  }, teams);
  await page.getByRole('button', { name: 'My workflows', exact: true }).click();
  await page.getByRole('navigation', { name: 'Team workspace' }).waitFor();
}
// Every control of the toolbar, and whether each lies inside the bar.
const layout = (page) => page.evaluate(() => {
  const bar = document.querySelector('.company-toolbar').getBoundingClientRect();
  const inside = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= bar.left - 0.5 && r.right <= bar.right + 0.5; };
  const nav = document.querySelector('.company-team-nav');
  return {
    actions: [...document.querySelectorAll('.company-toolbar__actions .bz-btn')].map((b) => ({ name: b.getAttribute('aria-label'), inside: inside(b) })),
    left: Math.round(document.querySelector('.company-toolbar__left').getBoundingClientRect().width),
    navFits: nav.scrollWidth <= nav.clientWidth + 1,
    shown: [...document.querySelectorAll('.company-toolbar__left button')].filter(inside).map((b) => b.getAttribute('aria-label') || b.innerText.trim()),
  };
});

test('the toolbar keeps every control in view at the widths the window allows', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await mount(page);
    for (const width of [1440, 1000, 800, 721, 720, 680, 640, 600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      const m = await layout(page);
      assert.deepEqual(m.actions, [{ name: 'Import a workflow', inside: true }, { name: 'New workflow', inside: true }], `${width}: Import and New workflow inside the bar`);
      assert.ok(m.left > 200, `${width}: the team navigation keeps its room (${m.left}px)`);
      assert.equal(m.navFits, true, `${width}: the team navigation fits its place`);
      for (const name of ['Workflows home', 'My workflows']) assert.ok(m.shown.some((s) => s.includes(name)), `${width}: ${name} in view (${m.shown.join(', ')})`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}: no sideways scroll`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the toolbar reads well in dark and light at 1440 and 720', { skip: !url || !shots, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const theme of ['default', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 700 } });
      await mount(page, { theme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${shots}/toolbar-${theme}-${width}.png`, clip: { x: 0, y: 0, width, height: 220 } });
      await page.close();
    }
  } finally { await browser.close(); }
});
