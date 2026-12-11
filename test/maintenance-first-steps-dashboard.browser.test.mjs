// The team's screen around a new maintenance team's first steps: the invitation to a guided tour stays offered, but
// quieter, so the first step is the screen's one filled button (DESIGN.md: one primary action per context). On a
// screen without first steps, the invitation's Start is filled as before. Fixture data only.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;

async function mount(page, { firstSteps }) {
  await page.route('**/*', (route) => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}*{box-sizing:border-box}</style></head><body><div id="app"></div></body></html>');
  await page.evaluate(async (firstSteps) => {
    localStorage.clear();
    const run = { visible: firstSteps, done: 0, next: 'register', facts: {}, steps: [{ key: 'register', status: 'todo' }, { key: 'layout', status: 'waiting' }, { key: 'mailbox', status: 'todo' }, { key: 'clientLink', status: 'waiting' }] };
    const brief = { generatedAt: Date.now(), since: Date.now() - 86400000, seenAt: null, empty: true, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } };
    window.electronAPI = {
      localExecutionStatus: async () => ({ observedAt: Date.now(), loaded: 1, loading: 0, activeRequests: 0, activityComplete: true }),
      store: { get: async () => [] },
      db: {
        companions: { list: async () => [] },
        teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} },
        gmao: new Proxy({ firstRun: async () => run, brief: async () => brief, manuals: async () => ({ manuals: [] }), onChanged: () => () => {} }, { get: (target, name) => target[name] ?? (async () => ({})) }),
      },
    };
    const viewSource = await fetch('/src/components/company/CompanyDashboard.vue').then((r) => r.text());
    const { createApp, h, reactive } = await import(viewSource.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyDashboard.vue');
    const { default: store } = await import('/src/stores/companyStore.js');
    const { makeCharter } = await import('/src/services/company/charter.js');
    const { buildWorkspaceBlueprint } = await import('/src/services/company/workspaceBlueprints.js');
    const { i18n, createI18nPlugin } = await import(viewSource.match(/from ["']([^"']*\/i18n\/index\.js(?:\?[^"']*)?)["']/)?.[1] || '/src/i18n/index.js');
    i18n.setLocale('fr');
    const charter = makeCharter({ name: 'Martin Maintenance', mission: 'Entretenir les installations des clients.', roles: { CEO: { companion: 'alex' } } });
    charter.id = 'new-cmms'; charter.status = 'paused'; charter.workspace = buildWorkspaceBlueprint({ templateId: 'hvac_residential' });
    const state = reactive({ ...store.state, audit: [], goals: [], issues: [], catalog: [], approvals: [], gmao: { contract: { name: 'Opérations' }, clients: [], sites: [], workOrders: [], serviceContracts: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], notifications: [], handoffs: [], assets: [], attachmentSheets: [], documentIntake: [], outbox: [], suppliers: [], rates: [], kpis: {} } });
    store.refreshActive = async () => {};
    createApp({ render: () => h(View, { charter, state, initialView: 'gmao' }) }).use(createI18nPlugin()).mount('#app');
  }, firstSteps);
}
const filled = async (page) => (await page.locator('.bz-btn--primary:visible').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

test('beside a new maintenance team\'s first steps, the tour invitation is offered without taking the filled button', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await mount(page, { firstSteps: true });
    await page.getByRole('region', { name: 'Premiers pas' }).waitFor();
    const invite = page.locator('.company-tour-invite');
    await invite.waitFor();
    const start = invite.getByRole('button', { name: 'Commencer', exact: true });
    assert.equal(await start.isVisible(), true, 'the tour is still offered');
    const shown = await filled(page);
    assert.equal(shown.length, 1, `one filled button: ${shown.join(' | ')}`);
    assert.match(shown[0], /Importer le registre/);
    assert.deepEqual(errors, []);
    await page.close();

    // Without first steps, the invitation's Start is filled as before.
    const later = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await mount(later, { firstSteps: false });
    const again = later.locator('.company-tour-invite').getByRole('button', { name: 'Commencer', exact: true });
    await again.waitFor();
    await later.waitForTimeout(300);
    assert.match(await again.getAttribute('class'), /bz-btn--primary/);
  } finally { await browser.close(); }
});
