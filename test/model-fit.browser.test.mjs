import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

// A model a team needs that does not fit this device is not a download: the team says so, with the
// smaller version that fits, and using it is the owner's click. No model name appears in the notice.
test('a too-large model is said with its smaller version, and only what fits is downloaded', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  const shots = process.env.BONZAI_SHOTS;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:20px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div class="bz-tab-shell company-tab company-screen"><main id="app"></main></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      window.fixture = { saves: [], downloads: [] };
      window.electronAPI = { localExecutionStatus: async () => ({ loaded: 1, loading: 0, activeRequests: 0, activityComplete: true, observedAt: Date.now() }), onModelChanged: () => () => {},
        store: { get: async () => null, set: async () => {} }, checkModel: async () => false,
        downloadModel: async (_url, filename) => { window.fixture.downloads.push(filename); return { savedPath: `/fixture/${filename}` }; },
        // A 16 GB laptop: fixture hardware only.
        systemInformation: async () => ({ memBudget: 16e9, vram: 0, platform: 'darwin', gpu: 'Apple M2' }),
        db: { team: { onChanged: () => () => {}, brief: async () => [] }, companions: { list: async () => [{ id: 'fixture-writer', name: 'Writer', isCustom: 1 }, { id: 'fixture-editor', name: 'Editor', isCustom: 1 }] }, teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} } } };
      const { smartAgentCatalog } = await import('/src/services/smartAgentCatalog.js');
      smartAgentCatalog.agents.push({ id: 'fixture-writer', name: 'Writer', isCustom: true }, { id: 'fixture-editor', name: 'Editor', isCustom: true });
      const { listAllLLMs } = await import('/src/skills/flagship.js');
      const large = listAllLLMs().find(model => model.baseKey === 'qwen3_5_122b_a10b' && model.tier === 'q4');
      window.fixture.large = large.key; window.fixture.largeName = large.name;
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: View } = await import('/src/components/company/CompanyDashboard.vue');
      const { default: store } = await import('/src/stores/companyStore.js');
      const { makeCharter } = await import('/src/services/company/charter.js');
      const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale('en');
      const charter = reactive(makeCharter({ name: 'Ledger Desk', mission: 'Answer customer questions about invoices.', roles: { CEO: { companion: 'fixture-writer', llm: large.key }, CFO: { companion: 'fixture-editor', llm: 'llm_qwen3_5_4b' } } }));
      charter.id = 'ledger'; charter.status = 'paused';
      const state = reactive({ ...store.state, audit: [], issues: [], goals: [], approvals: [], catalog: [] });
      store.refreshActive = async () => {};
      store.update = async next => { window.fixture.saves.push(next); Object.assign(charter, next); };
      window.fixture.i18n = i18n;
      createApp({ render: () => h(View, { charter, state, initialView: 'org' }) }).use(createI18nPlugin()).mount('#app');
    }, await servedDepsVersion(url));
    const notice = page.getByRole('region', { name: 'Models too large for this device' });
    await notice.getByText(/does not fit this device\. Its smaller version does: [\d.]+ GB to download\./).waitFor();
    assert.equal(await notice.getByText(await page.evaluate(() => window.fixture.largeName)).count(), 0, 'no model name in the notice');
    assert.equal(await notice.getByText(/market/i).count(), 0, 'the market is not configured (the default): no market wording');
    if (shots) await page.screenshot({ path: `${shots}/model-fit-notice.png` });
    // Only the model that fits is downloaded.
    await page.locator('.bz-download-requirement').getByRole('button', { name: 'Download' }).click();
    await page.waitForFunction(() => window.fixture.downloads.length > 0);
    const downloads = await page.evaluate(() => window.fixture.downloads);
    assert.ok(downloads.every(name => !/122b/.test(name)), `nothing too large is downloaded: ${downloads}`);
    // Using the smaller version moves the role, on the owner's click (here in French).
    await notice.getByRole('button', { name: 'Use the smaller version' }).waitFor();
    await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
    await page.getByRole('region', { name: 'Modèles trop grands pour cet appareil' }).getByRole('button', { name: 'Utiliser la version plus petite' }).click();
    await page.waitForFunction(() => window.fixture.saves.length === 1);
    const saved = await page.evaluate(() => window.fixture.saves[0].roles);
    assert.notEqual(saved.CEO.llm, await page.evaluate(() => window.fixture.large));
    assert.match(saved.CEO.llm, /qwen3_5/);
    assert.equal(saved.CFO.llm, 'llm_qwen3_5_4b');
    assert.equal(await page.locator('.model-fit').count(), 0, 'once the role uses the smaller version, nothing too large is left to say');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('where the market is configured, the notice says a paid run on a given model cannot be bought there', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body class="dark"><main id="app"></main></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { CONFIG } = await import('/src/config/web3.config.js');
      // Fixture addresses only: nothing is called on any network.
      CONFIG.contributionEconomy.jobEscrowAddress = `0x${'4'.repeat(40)}`; CONFIG.companionTokenFactory.contractAddress = `0x${'5'.repeat(40)}`;
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Fit } = await import('/src/components/company/CompanyModelFit.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js'); i18n.setLocale('en');
      createApp({ render: () => h(Fit, { items: [{ key: 'fixture-large', smaller: null }] }) }).use(createI18nPlugin()).mount('#app');
    }, await servedDepsVersion(url));
    const notice = page.getByRole('region', { name: 'Models too large for this device' });
    await notice.getByText('A model of this team does not fit this device, and no smaller version does.').waitFor();
    await notice.getByText('A paid run on a given model cannot be bought on the market: a job cannot name its model.').waitFor();
    assert.equal(await notice.getByRole('button').count(), 0, 'nothing to click when no smaller version fits');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
