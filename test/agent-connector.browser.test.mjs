import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { guardLocalServers } from './helpers/local-servers.mjs';

// The connector for agents on this device (TEAM_OUTCOMES standard 8), as the owner sees it in a team's
// Connectors: off by default, switched on by the owner's click with a token shown once, the team's privacy
// rule, and what was served from the team or withheld.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const AT = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m); // Martinique is four hours behind UTC
const calls = [
  { id: 3, at: AT(10, 15, 12), client: 'claude-code/2.1', tool: 'search_register', query: 'Hôtel du Parc', served: [{ teamId: 'sales', team: 'Ventes', items: 1 }], withheld: [{ teamId: 'upkeep', team: 'Maintenance Sud' }] },
  { id: 2, at: AT(10, 15, 10), client: 'claude-code/2.1', tool: 'list_open_tasks', query: '', served: [{ teamId: 'upkeep', team: 'Maintenance Sud', items: 4 }], withheld: [] },
  { id: 1, at: AT(10, 15, 9), client: 'claude-code/2.1', tool: 'list_teams', query: '', served: [{ teamId: 'upkeep', team: 'Maintenance Sud', items: 1 }], withheld: [] },
];
const DATA = /Hôtel du Parc|claude-code\/2\.1|http:\/\/127\.0\.0\.1:47731\/mcp|bz_[\w-]+|share|lock|127\.0\.0\.1|MCP|BonzAI|Bearer/g;

async function mount(page, { theme = 'dark', locale = 'en', charter, enabled = false, error = null } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ calls, locale, charter, enabled, error }) => {
    const state = { enabled, hasToken: enabled, listening: enabled && !error, port: 47731, address: enabled && !error ? 'http://127.0.0.1:47731/mcp' : null, error };
    window.fixture = { calls: [], state };
    window.electronAPI = { db: { agentConnector: {
      status: async () => ({ ...window.fixture.state }),
      served: async (input) => { window.fixture.calls.push(['served', input]); return structuredClone(calls).filter((c) => c.served.some((s) => s.teamId === input.teamId) || c.withheld.some((s) => s.teamId === input.teamId)); },
      setEnabled: async (on) => {
        window.fixture.calls.push(['setEnabled', on]);
        window.fixture.state = { ...window.fixture.state, enabled: on, hasToken: on, listening: on, address: on ? 'http://127.0.0.1:47731/mcp' : null, error: null };
        return { ...window.fixture.state, token: on ? 'bz_Zr7Kq2Xw9Lm4Np6Tv8Yb1Cd3Fg5Hj0Ks2Lm4Np6Qr8St' : null };
      },
      rotate: async () => { window.fixture.calls.push(['rotate']); return { ...window.fixture.state, token: 'bz_NEWt0kenNEWt0kenNEWt0kenNEWt0kenNEWt0kenNEW' }; },
      onServed: () => () => {},
    } } };
    const source = await fetch('/src/components/company/CompanyAgentConnector.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { default: AgentConnector } = await import('/src/components/company/CompanyAgentConnector.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    createApp({ render: () => h(AgentConnector, { charter }) }).use(createI18nPlugin()).mount('#app');
  }, { calls, locale, charter, enabled, error });
}

const upkeep = { id: 'upkeep', name: 'Maintenance Sud', template: { id: 'hvac_residential' } };
const sales = { id: 'sales', name: 'Ventes', template: { id: 'sales_team' }, privacy: { providers: true } };
const launch = async () => guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
const context = (browser, width = 1440) => browser.newContext({ viewport: { width, height: 1000 }, timezoneId: 'America/Martinique', locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] });
const flat = (s) => s.replace(/\s+/g, ' ').trim();

test('off until the owner switches it on; then the address and a token shown once; the team says what it keeps and what was served', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await (await context(browser)).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page, { charter: upkeep });
    const section = page.locator('.agent-conn');
    const toggle = page.getByRole('switch', { name: 'Serve agents on this device' });
    await page.locator('.agent-conn__calls li').first().waitFor();
    assert.equal(await toggle.getAttribute('aria-checked'), 'false', 'off by default');
    assert.equal(await page.locator('.agent-conn__access').count(), 0, 'no address and no token while off');
    // This team keeps its records here: what an agent asked of it was withheld, what it may serve is counted.
    assert.match(flat(await section.innerText()), /This team keeps its records on this device: nothing is served from it until you turn on its providers switch\./);
    assert.deepEqual((await page.locator('.agent-conn__calls li').allInnerTexts()).map(flat), [
      'Dec 10, 11:12 AM Register search · Hôtel du Parc claude-code/2.1 Withheld',
      'Dec 10, 11:10 AM Open tasks claude-code/2.1 Served: 4',
      'Dec 10, 11:09 AM Team list claude-code/2.1 Served: 1',
    ]);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), [['served', { teamId: 'upkeep', limit: 20 }]], 'opening the view switches nothing on');

    // The owner's click: on, with the address and the token, shown once.
    await toggle.click();
    await page.locator('.agent-conn__token').waitFor();
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    assert.match(flat(await page.locator('.agent-conn__access').innerText()), /^Address http:\/\/127\.0\.0\.1:47731\/mcp Copy Token bz_Zr7Kq2Xw9Lm4Np6Tv8Yb1Cd3Fg5Hj0Ks2Lm4Np6Qr8St Copy Shown once\. Give it to the agent as a bearer token; switching off forgets it\. New token$/);
    await page.locator('.agent-conn__access dd').nth(1).getByRole('button', { name: 'Copy' }).click();
    await page.getByRole('button', { name: 'Copied' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'bz_Zr7Kq2Xw9Lm4Np6Tv8Yb1Cd3Fg5Hj0Ks2Lm4Np6Qr8St');

    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.mouse.move(0, 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await section.screenshot({ path: `${shots}/agent-connector-${theme}-${width}.png` });
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.setViewportSize({ width: 1440, height: 1000 });
    }

    await page.getByRole('button', { name: 'New token' }).click();
    await page.getByText('bz_NEWt0kenNEWt0kenNEWt0kenNEWt0kenNEWt0kenNEW').waitFor();
    // Off again: the token is gone from the screen.
    await toggle.click();
    await page.waitForFunction(() => !document.querySelector('.agent-conn__access'));
    assert.deepEqual((await page.evaluate(() => window.fixture.calls)).slice(1), [['setEnabled', true], ['rotate'], ['setEnabled', false]]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('a served team says so, a token not shown again is said, and a port another program holds is said', { skip: !url, timeout: 60000 }, async () => {
  const browser = await launch();
  try {
    const page = await (await context(browser)).newPage();
    await mount(page, { charter: sales, enabled: true, error: 'in_use' });
    await page.getByRole('alert').getByText('Port 47731 is used by another program.').waitFor();
    const text = flat(await page.locator('.agent-conn').innerText());
    assert.match(text, /This team is served: its providers switch is on, or it keeps no records about people or companies\./);
    assert.match(text, /The token was shown when you switched the connector on\. Issue a new one to see it again\./);
    assert.deepEqual((await page.locator('.agent-conn__calls li').allInnerTexts()).map(flat), ['Dec 10, 11:12 AM Register search · Hôtel du Parc claude-code/2.1 Served: 1']);
  } finally { await browser.close(); }
});

test('the connector reads in every language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await launch();
  try {
    for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
      const page = await (await context(browser)).newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { locale, charter: upkeep });
      await page.locator('.agent-conn__calls li').first().waitFor();
      await page.locator('.agent-conn__toggle').click();
      await page.locator('.agent-conn__token').waitFor();
      const text = flat((await page.locator('.agent-conn').innerText()).replace(DATA, ''));
      assert.doesNotMatch(text, /\b(?:Agents on this device|Serve agents|Address|Copy|Shown once|New token|This team|What it served|Register search|Open tasks|Team list|Served|Withheld|Dec|AM|PM)\b/, `${locale}: ${text}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
